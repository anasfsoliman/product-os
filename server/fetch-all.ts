import "server-only";
import { db } from "./db.ts";
import { safeError } from "./http.ts";
import { readSources } from "./connectors/readonly.ts";
import { runGithubFetch } from "./connectors/github.ts";
import { runTransitionalSync } from "./clickup-sync.ts";
import { ownWorkspaceId } from "./workspace-auth.ts";

export type FetchAllResult = {
  provider: string;
  status: "succeeded" | "failed" | "partial" | "skipped";
  detail: string;
}[];

// One combined run (PRD §9): a failure in any one source never discards
// another source's already-fetched results — each provider/config is
// isolated in its own try/catch, mirroring the per-project isolation already
// used inside the GitHub connector itself. Only sources this user has
// actually connected (or has an active ClickUp import config for) are
// attempted — an unconnected provider is reported as "skipped", not an error.
export async function fetchAllForUser(
  user: string,
  workspaceId: string,
  triggeredBy: "scheduled" | "manual_all",
): Promise<FetchAllResult> {
  const results: FetchAllResult = [];

  const { rows: connections } = await db().query(
    "SELECT provider FROM connections WHERE user_id=$1 AND status='connected'",
    [user],
  );
  const connected = new Set(connections.map((r: any) => r.provider as string));

  if (connected.has("github")) {
    try {
      const r = await runGithubFetch(user, triggeredBy);
      results.push({
        provider: "github",
        status: r.status === "succeeded" ? "succeeded" : (r.status as "partial" | "failed"),
        detail: "Fetched " + Object.keys(r.coverage).length + " board(s).",
      });
    } catch (e) {
      results.push({ provider: "github", status: "failed", detail: safeError(e) });
    }
  } else {
    results.push({ provider: "github", status: "skipped", detail: "Not connected." });
  }

  for (const p of ["gmail", "readai"] as const) {
    if (!connected.has(p)) {
      results.push({ provider: p, status: "skipped", detail: "Not connected." });
      continue;
    }
    try {
      const r = await readSources(user, p);
      results.push({
        provider: p,
        status: r.coverage.complete ? "succeeded" : "partial",
        detail: r.coverage.detail,
      });
    } catch (e) {
      results.push({ provider: p, status: "failed", detail: safeError(e) });
    }
  }

  if (connected.has("clickup")) {
    try {
      const r = await readSources(user, "clickup");
      results.push({
        provider: "clickup",
        status: r.coverage.complete ? "succeeded" : "partial",
        detail: r.coverage.detail,
      });
    } catch (e) {
      results.push({ provider: "clickup", status: "failed", detail: safeError(e) });
    }
  } else {
    results.push({ provider: "clickup", status: "skipped", detail: "Not connected." });
  }

  // Transitional sync for every active ClickUp import in this workspace —
  // separate from the bounded suggestion-read branch above. Uses the calling
  // user's own ClickUp token, same assumption the GitHub connector already
  // makes: one connecting identity's access represents the workspace's board.
  const { rows: configs } = await db().query(
    "SELECT id, list_name FROM clickup_import_configs WHERE workspace_id=$1 AND status='active'",
    [workspaceId],
  );
  for (const config of configs) {
    try {
      const r = await runTransitionalSync(user, config.id);
      results.push({
        provider: "clickup-sync:" + config.list_name,
        status: "succeeded",
        detail: `${r.applied} applied, ${r.flagged} flagged, ${r.proposed} queued for approval.`,
      });
    } catch (e) {
      results.push({
        provider: "clickup-sync:" + config.list_name,
        status: "failed",
        detail: safeError(e),
      });
    }
  }

  return results;
}

// Scheduled sweep (PRD: one combined run daily at 09:00 Africa/Cairo) — every
// user with at least one connected source is fetched independently; one
// user's failure never blocks another's.
export async function runScheduledSweep() {
  const { rows: users } = await db().query(
    "SELECT DISTINCT user_id FROM connections WHERE status='connected'",
  );
  const summary: { userId: string; results: FetchAllResult }[] = [];
  for (const { user_id } of users) {
    try {
      const workspaceId = await ownWorkspaceId(user_id);
      summary.push({
        userId: user_id,
        results: await fetchAllForUser(user_id, workspaceId, "scheduled"),
      });
    } catch (e) {
      summary.push({
        userId: user_id,
        results: [{ provider: "all", status: "failed", detail: safeError(e) }],
      });
    }
  }
  return summary;
}
