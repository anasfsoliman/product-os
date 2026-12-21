import "server-only";
import { z } from "zod";
import { db, audit } from "./db.ts";
import { requireMember } from "./workspace-auth.ts";
import { session } from "./auth.ts";
import { publicWorkspaceId } from "./public-api.ts";

const PAGE = z.enum(["backlog", "projects", "roadmap"]);

const SaveInput = z
  .object({
    workspaceId: z.string().uuid(),
    page: PAGE,
    name: z.string().min(1).max(80),
    queryString: z.string().max(2000),
  })
  .strict();

// Saved views are PM-specific (PRD §12) — a contributor may view the backlog/
// projects/roadmap pages but cannot save a view for later. Enforced here, the
// same way every other PM-only action in this app is (server/alignments.ts,
// server/chat.ts, server/estimates.ts, server/approval-engine.ts all call the
// identical requireMember(..., "pm")).
export async function saveView(user: string, body: unknown) {
  const input = SaveInput.parse(body);
  await requireMember(user, input.workspaceId, "pm");
  // Saving under a name that already exists for this user+page replaces it —
  // the PM adjusted filters and wants the same named view updated, not a
  // confusing second entry with the same name.
  const { rows } = await db().query(
    `INSERT INTO saved_views(workspace_id,user_id,page,name,query_string)
     VALUES($1,$2,$3,$4,$5)
     ON CONFLICT (user_id,page,name) DO UPDATE SET query_string=EXCLUDED.query_string
     RETURNING id`,
    [input.workspaceId, user, input.page, input.name, input.queryString],
  );
  await audit(user, "saved_view.saved", {
    workspaceId: input.workspaceId,
    page: input.page,
    name: input.name,
  });
  return { id: rows[0].id };
}

export async function listSavedViews(user: string, workspaceId: string, page: string) {
  await requireMember(user, workspaceId, "pm");
  const { rows } = await db().query(
    "SELECT id,name,query_string FROM saved_views WHERE user_id=$1 AND workspace_id=$2 AND page=$3 ORDER BY name ASC",
    [user, workspaceId, PAGE.parse(page)],
  );
  return rows;
}

const RemoveInput = z
  .object({ workspaceId: z.string().uuid(), id: z.string().uuid() })
  .strict();

export async function removeSavedView(user: string, body: unknown) {
  const input = RemoveInput.parse(body);
  await requireMember(user, input.workspaceId, "pm");
  // Scoped to user_id too — a PM can never remove another PM's saved view,
  // even within the same workspace (these are personal, not shared, views).
  const { rowCount } = await db().query(
    "DELETE FROM saved_views WHERE id=$1 AND user_id=$2 AND workspace_id=$3",
    [input.id, user, input.workspaceId],
  );
  if (!rowCount) throw Error("not_found");
  await audit(user, "saved_view.removed", { workspaceId: input.workspaceId, id: input.id });
  return { removed: true };
}

// Resolves the workspace id to show the PM-only saved-views widget for, or
// null if the viewer isn't signed in, isn't a PM/admin member of the workspace
// actually being shown, or the deployment has no public workspace configured
// yet. Used by the public backlog/projects/roadmap pages, which otherwise
// have no auth check at all — anonymous visitors are the first-class case
// there, not an edge case, so this never redirects or throws.
export async function resolvePmWorkspaceId(): Promise<string | null> {
  try {
    const user = await session();
    if (!user) return null;
    const workspaceId = publicWorkspaceId();
    await requireMember(user.id, workspaceId, "pm");
    return workspaceId;
  } catch {
    return null;
  }
}
