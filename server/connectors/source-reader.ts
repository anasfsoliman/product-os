import type { Provider, SourceItem } from "../../lib/integration-types.ts";
import { safeLink } from "../../lib/integration-types.ts";
export async function readContent(
  p: Exclude<Provider, "notion">,
  settings: any,
  get: (url: string) => Promise<any>,
) {
  const items: SourceItem[] = [];
  let complete = true;
  if (p === "gmail") {
    if (!settings.query) throw Error("mapping_required");
    const result = await get(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages?" +
        new URLSearchParams({ q: settings.query, maxResults: "25" }),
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
        items.push({
          id: "gmail:" + m.id,
          provider: p,
          title: h("subject"),
          text: text.slice(0, 12000),
          url: "https://mail.google.com/mail/u/0/#all/" + thread.id,
          requester: h("from"),
          date: new Date(Number(m.internalDate)).toISOString(),
        });
      }
    }
  } else if (p === "readai") {
    const since = Date.now() - Number(settings.lookbackDays || 14) * 86400000;
    const query = new URLSearchParams({
      limit: "10",
      "start_time_ms.gte": String(since),
    });
    ["summary", "action_items", "transcript"].forEach((x) =>
      query.append("expand[]", x),
    );
    const result = await get("https://api.read.ai/v1/meetings?" + query);
    complete = !result.has_more;
    for (const m of result.data || [])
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
  return { items, complete };
}
