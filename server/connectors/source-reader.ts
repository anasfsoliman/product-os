import type { Provider, SourceItem } from "../../lib/integration-types.ts";
import { safeLink } from "../../lib/integration-types.ts";

// Durable per-connection checkpoint (persisted in connections.settings.checkpoint
// by server/connectors/readonly.ts). cursorDate anchors the initial 60-day
// lookback and then advances forward; pageToken resumes a single in-progress
// paginated walk that got cut off, so a later run never silently skips content
// between where one run stopped and the next run's default window would start.
export type Checkpoint = { cursorDate: string | null; pageToken: string | null };
const INITIAL_LOOKBACK_DAYS = 60;
function defaultCursor() {
  return new Date(Date.now() - INITIAL_LOOKBACK_DAYS * 86400000).toISOString();
}
function gmailDateQualifier(iso: string) {
  const d = new Date(iso);
  return (
    "after:" +
    d.getUTCFullYear() +
    "/" +
    String(d.getUTCMonth() + 1).padStart(2, "0") +
    "/" +
    String(d.getUTCDate()).padStart(2, "0")
  );
}

export async function readContent(
  p: Exclude<Provider, "notion">,
  settings: any,
  get: (url: string) => Promise<any>,
  checkpoint?: Checkpoint,
) {
  const items: SourceItem[] = [];
  let complete = true;
  let nextCheckpoint: Checkpoint = checkpoint ?? { cursorDate: null, pageToken: null };
  if (p === "gmail") {
    if (!settings.query) throw Error("mapping_required");
    const cursorDate = checkpoint?.cursorDate ?? defaultCursor();
    // Mid-walk resume (a prior run's nextPageToken) takes priority over the
    // date qualifier — Gmail's own pageToken already encodes "where we were".
    const effectiveQuery = checkpoint?.pageToken
      ? settings.query
      : settings.query + " " + gmailDateQualifier(cursorDate);
    const params = new URLSearchParams({ q: effectiveQuery, maxResults: "25" });
    if (checkpoint?.pageToken) params.set("pageToken", checkpoint.pageToken);
    const result = await get(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages?" + params,
    );
    complete = !result.nextPageToken;
    const threadIds = [
      ...new Set<string>((result.messages || []).map((m: any) => m.threadId)),
    ];
    if (threadIds.length > 10) complete = false;
    const threads = await Promise.all(
      threadIds
        .slice(0, 10)
        .map((id) =>
          get(
            "https://gmail.googleapis.com/gmail/v1/users/me/threads/" +
              encodeURIComponent(id) +
              "?format=full",
          ),
        ),
    );
    let maxSeen = cursorDate;
    for (const thread of threads) {
      for (const m of thread.messages || []) {
        const headers = m.payload?.headers || [];
        const h = (n: string) =>
          headers.find((x: any) => x.name.toLowerCase() === n)?.value || "";
        const parts = (v: any): string =>
          v?.mimeType === "text/plain" && v.body?.data
            ? Buffer.from(v.body.data, "base64url").toString("utf8")
            : (v?.parts || []).map(parts).join("\n");
        const text = parts(m.payload) || m.snippet || "";
        if (text.length > 12000) complete = false;
        const date = new Date(Number(m.internalDate)).toISOString();
        if (date > maxSeen) maxSeen = date;
        items.push({
          id: "gmail:" + m.id,
          provider: p,
          title: h("subject"),
          text: text.slice(0, 12000),
          url: "https://mail.google.com/mail/u/0/#all/" + thread.id,
          requester: h("from"),
          date,
        });
      }
    }
    // Only advance the cursor once a page walk is genuinely done (no
    // nextPageToken) — a truncated page keeps the SAME cursorDate and stores
    // Gmail's own pageToken instead, so the next run resumes mid-walk rather
    // than restarting from the date qualifier and re-fetching the same window.
    nextCheckpoint = result.nextPageToken
      ? { cursorDate, pageToken: result.nextPageToken }
      : { cursorDate: maxSeen, pageToken: null };
  } else if (p === "readai") {
    // lookbackDays only shapes the FIRST (checkpoint-less) fetch — an explicit
    // user setting there overrides the 60-day default for that one fetch;
    // every fetch after that uses the real advancing cursor instead, ignoring
    // lookbackDays entirely.
    const cursorDate =
      checkpoint?.cursorDate ??
      new Date(
        Date.now() -
          Number(settings.lookbackDays || INITIAL_LOOKBACK_DAYS) * 86400000,
      ).toISOString();
    const since = new Date(cursorDate).getTime();
    const query = new URLSearchParams({
      limit: "10",
      "start_time_ms.gte": String(since),
    });
    ["summary", "action_items", "transcript"].forEach((x) =>
      query.append("expand[]", x),
    );
    const result = await get("https://api.read.ai/v1/meetings?" + query);
    complete = !result.has_more;
    let maxSeenMs = new Date(cursorDate).getTime();
    for (const m of result.data || []) {
      if (m.start_time_ms > maxSeenMs) maxSeenMs = m.start_time_ms;
      items.push({
        id: "readai:" + m.id,
        provider: p,
        title: m.title || "Meeting",
        text: JSON.stringify({
          summary: m.summary,
          action_items: m.action_items,
          transcript: m.transcript?.text,
        }).slice(0, 16000),
        url: safeLink(m.report_url || ""),
        requester: m.owner?.email || "",
        date: new Date(m.start_time_ms).toISOString(),
      });
    }
    // ReadAI's API exposes has_more but no documented resumable page token here
    // — a partial run keeps the same cursor (so the next run re-covers this
    // window rather than skipping it); a complete run advances to the latest
    // meeting start time actually seen.
    nextCheckpoint = {
      cursorDate: complete ? new Date(maxSeenMs).toISOString() : cursorDate,
      pageToken: null,
    };
  } else {
    if (!settings.teamId || !settings.assigneeId)
      throw Error("mapping_required");
    const q = new URLSearchParams({
      page: "0",
      include_closed: "true",
      subtasks: "true",
    });
    if (!settings.includeTeamContext) q.set("assignees[]", settings.assigneeId);
    const result = await get(
      "https://api.clickup.com/api/v2/team/" +
        encodeURIComponent(settings.teamId) +
        "/task?" +
        q,
    );
    complete = result.last_page === true || (result.tasks || []).length < 100;
    // Bounded extraction, with explicit incomplete coverage instead of claiming every source was checked.
    await Promise.all(
      (result.tasks || []).slice(0, 20).map(async (t: any) => {
        let comments = "";
        try {
          const r = await get(
            "https://api.clickup.com/api/v2/task/" +
              encodeURIComponent(t.id) +
              "/comment",
          );
          comments = JSON.stringify(r.comments || []).slice(0, 5000);
          if ((r.comments || []).length >= 25) complete = false;
        } catch {
          complete = false;
        }
        items.push({
          id: "clickup:" + t.id,
          provider: p,
          title: t.name,
          text: JSON.stringify({
            assignedToYou: (t.assignees || []).some(
              (a: any) => String(a.id) === String(settings.assigneeId),
            ),
            description: t.description,
            status: t.status,
            priority: t.priority,
            due: t.due_date ? new Date(Number(t.due_date)).toISOString() : null,
            list: t.list,
            folder: t.folder,
            space: t.space,
            comments,
          }).slice(0, 12000),
          url: safeLink(t.url || ""),
          requester: t.creator?.email || "",
          date: new Date(Number(t.date_updated)).toISOString(),
        });
      }),
    );
    if ((result.tasks || []).length > 20) complete = false;
  }
  return { items, complete, nextCheckpoint };
}
