import "server-only";
import { Mapping, type NotionTask } from "../../lib/integration-types.ts";
import { token } from "./oauth.ts";
import { jsonFetch } from "../http.ts";
import { db } from "../db.ts";
import {
  validateMapping,
  readTask,
  sortedTasks,
  type Schema,
} from "./notion-model.ts";
export const NOTION_VERSION = "2026-03-11";
export async function notion(
  user: string,
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
) {
  return jsonFetch(
    "https://api.notion.com/v1/" + path,
    {
      method,
      headers: {
        Authorization: "Bearer " + (await token(user, "notion")),
        "Notion-Version": NOTION_VERSION,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
    "notion",
  );
}
export async function mapping(user: string) {
  const { rows } = await db().query(
    "SELECT settings FROM connections WHERE user_id=$1 AND provider='notion'",
    [user],
  );
  const parsed = Mapping.safeParse(rows[0]?.settings?.mapping);
  if (!parsed.success) throw Error("mapping_required");
  return parsed.data;
}
export async function schema(user: string, id: string): Promise<Schema> {
  if (!/^[a-f\d-]{36}$/i.test(id)) throw Error("invalid_request");
  return notion(user, "data_sources/" + id);
}
export async function notionTasks(user: string) {
  const map = await mapping(user);
  const definition = await schema(user, map.dataSourceId);
  validateMapping(map, definition);
  const pages: any[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 50; i++) {
    const batch = await notion(
      user,
      "data_sources/" + map.dataSourceId + "/query",
      { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) },
    );
    pages.push(...batch.results);
    if (!batch.has_more) {
      await db().query(
        "UPDATE connections SET last_sync=now(),last_error=NULL WHERE user_id=$1 AND provider='notion'",
        [user],
      );
      return {
        tasks: sortedTasks(
          pages
            .filter((p) => !p.archived && !p.in_trash)
            .map((p) => readTask(p, map)),
        ),
        map,
        definition,
      };
    }
    if (!batch.next_cursor || batch.next_cursor === cursor)
      throw Error("source_incomplete");
    cursor = batch.next_cursor;
  }
  throw Error("source_incomplete");
}
export async function discover(user: string) {
  const result = await notion(user, "search", {
    query: "All Tasks",
    filter: { value: "data_source", property: "object" },
    page_size: 100,
  });
  return {
    results: result.results.map((d: any) => ({
      id: d.id,
      name: d.title
        ?.map((t: any) => t.plain_text || t.text?.content || "")
        .join(""),
      url: d.url,
    })),
    hasMore: result.has_more,
  };
}
