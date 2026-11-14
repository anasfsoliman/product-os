import type { NotionTask } from "../../lib/integration-types.ts";
import { assertParent } from "./notion-model.ts";
export type Mutation = {
  kind: "create" | "update" | "reorder" | "initialize";
  dataSourceId: string;
  pageId?: string;
  properties: Record<string, unknown>;
  batch?: { pageId: string; properties: Record<string, unknown> }[];
};
// Caller must durably claim an approved proposal and verify its full snapshot first.
// The callback is set before network I/O so ambiguous failures can never auto-retry.
export async function applyMutation(
  p: Mutation,
  tasks: NotionTask[],
  approvalId: string,
  request: (path: string, body?: unknown, method?: string) => Promise<any>,
  onSending: () => void,
) {
  if (p.kind === "create") {
    onSending();
    return request("pages", {
      parent: { type: "data_source_id", data_source_id: p.dataSourceId },
      properties: p.properties,
      children: [
        {
          object: "block",
          type: "paragraph",
          paragraph: {
            rich_text: [
              {
                type: "text",
                text: {
                  content: "Product OS approval reference: " + approvalId,
                },
              },
            ],
          },
        },
      ],
    });
  }
  const changed: string[] = [];
  for (const item of p.batch || [
    { pageId: p.pageId!, properties: p.properties },
  ]) {
    const page = await request("pages/" + item.pageId);
    assertParent(page, p.dataSourceId);
    const baseline = tasks.find((t) => t.id === item.pageId);
    if (!baseline || page.last_edited_time !== baseline.editedAt)
      throw Error("conflict");
    onSending();
    await request(
      "pages/" + item.pageId,
      { properties: item.properties },
      "PATCH",
    );
    changed.push(item.pageId);
  }
  return { id: p.pageId, updated: changed };
}
