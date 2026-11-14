import type { Mapping, NotionTask } from "../../lib/integration-types.ts";
export type Property = {
  id: string;
  name: string;
  type: string;
  status?: { options: { name: string }[] };
  select?: { options: { name: string }[] };
};
export type Schema = { id: string; properties: Record<string, Property> };
export function property(schema: Schema, id: string) {
  return Object.values(schema.properties).find(
    (p) => p.id === id || p.name === id,
  );
}
export function validateMapping(map: Mapping, schema: Schema) {
  if (map.dataSourceId.replaceAll("-", "") !== schema.id.replaceAll("-", ""))
    throw Error("mapping_invalid");
  const required: Record<string, string[]> = {
    title: ["title"],
    status: ["status", "select"],
  };
  const optional: Record<string, string[]> = {
    priority: ["select"],
    due: ["date"],
    order: ["number"],
    action: ["rich_text"],
    source: ["url"],
  };
  const used = new Set<string>();
  for (const [field, types] of Object.entries({ ...required, ...optional })) {
    const id = map[field as keyof Mapping];
    if (typeof id !== "string" || !id) {
      if (required[field]) throw Error("mapping_invalid");
      continue;
    }
    const p = property(schema, id);
    if (!p || !types.includes(p.type) || used.has(p.id))
      throw Error("mapping_invalid");
    used.add(p.id);
  }
  const status = property(schema, map.status)!;
  const options = (status.status || status.select)!.options.map((o) => o.name);
  if (
    !options.includes(map.doneStatus) ||
    !options.includes(map.initialStatus) ||
    map.doneStatus === map.initialStatus
  )
    throw Error("mapping_invalid");
  if (map.priority) {
    const names = property(schema, map.priority)!.select!.options.map(
      (o) => o.name,
    );
    if (
      !map.priorities ||
      !Object.values(map.priorities).every((x) => names.includes(x))
    )
      throw Error("mapping_invalid");
  }
  return map;
}
export function readTask(page: any, map: Mapping): NotionTask {
  const value = (id?: string) =>
    id
      ? Object.values(page.properties || {}).find((p: any) => p.id === id) ||
        page.properties[id]
      : null;
  const text = (p: any, type: string) =>
    p?.[type]
      ?.map((x: any) => x.plain_text ?? x.text?.content ?? "")
      .join("") || "";
  const status: any = value(map.status),
    priority: any = value(map.priority),
    due: any = value(map.due),
    order: any = value(map.order);
  return {
    id: page.id,
    title: text(value(map.title), "title"),
    action: text(value(map.action), "rich_text"),
    status: status?.status?.name || status?.select?.name || "",
    priority: priority?.select?.name || "",
    due: due?.date?.start || "",
    order: typeof order?.number === "number" ? order.number : null,
    editedAt: page.last_edited_time,
    url: page.url,
    completed:
      (status?.status?.name || status?.select?.name) === map.doneStatus,
  };
}
export function sortedTasks(tasks: NotionTask[]) {
  return [...tasks].sort(
    (a, b) =>
      (a.order ?? Infinity) - (b.order ?? Infinity) || a.id.localeCompare(b.id),
  );
}
export function taskProperties(
  patch: Record<string, unknown>,
  map: Mapping,
  schema: Schema,
) {
  validateMapping(map, schema);
  const properties: Record<string, unknown> = {};
  const rt = (value: string) =>
    value ? [{ type: "text", text: { content: value } }] : [];
  for (const [field, value] of Object.entries(patch)) {
    if (
      ![
        "title",
        "status",
        "priority",
        "due",
        "action",
        "source",
        "order",
      ].includes(field)
    )
      throw Error("invalid_request");
    const id = map[field as keyof Mapping];
    if (typeof id !== "string" || !id)
      throw Error(
        field === "order" ? "order_property_required" : "mapping_required",
      );
    const p = property(schema, id)!;
    if (field === "title" || field === "action")
      properties[p.id] = { [p.type]: rt(String(value)) };
    else if (field === "status" || field === "priority") {
      const name =
        field === "priority"
          ? map.priorities?.[value as "High" | "Medium" | "Low"]
          : String(value);
      if (!(p.status || p.select)!.options.some((o) => o.name === name))
        throw Error("mapping_invalid");
      properties[p.id] = { [p.type]: { name } };
    } else if (field === "due")
      properties[p.id] = { date: value ? { start: value } : null };
    else if (field === "order") {
      if (typeof value !== "number" || !Number.isFinite(value))
        throw Error("invalid_request");
      properties[p.id] = { number: value };
    } else properties[p.id] = { url: value || null };
  }
  return properties;
}
export function assertParent(page: any, dataSource: string) {
  if (
    page.parent?.data_source_id?.replaceAll("-", "") !==
      dataSource.replaceAll("-", "") ||
    page.archived ||
    page.in_trash
  )
    throw Error("forbidden");
}
export function sameTitle(a: string, b: string) {
  return (
    a.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase() ===
    b.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()
  );
}
export function newRank(tasks: NotionTask[], pageId: string, targetId: string) {
  const sorted = sortedTasks(tasks);
  const from = sorted.findIndex((t) => t.id === pageId),
    to = sorted.findIndex((t) => t.id === targetId);
  if (from < 0 || to < 0 || from === to) throw Error("invalid_request");
  sorted.splice(to, 0, sorted.splice(from, 1)[0]);
  const prev = sorted[to - 1]?.order,
    next = sorted[to + 1]?.order;
  // Initializing an ordering column is a separate, explicitly reviewed batch.
  if (sorted.some((t) => t.order === null))
    throw Error("order_initialization_required");
  const rank =
    prev === undefined
      ? next! - 1024
      : next === undefined
        ? prev! + 1024
        : (prev! + next!) / 2;
  if (!Number.isFinite(rank) || rank === prev || rank === next)
    throw Error("order_rebalance_required");
  return rank;
}
