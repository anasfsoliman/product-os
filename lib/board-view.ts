// Pure grouping logic for the Backlog/Projects board (kanban) alternative view
// (PRD §12: table is the default, board is the alternative) — this never
// changes what data is fetched, only how already-fetched items are arranged,
// so it's kept separate from server/public-api.ts and directly unit-testable.
export function groupByStatusOrdered<T extends { status: string }>(
  items: T[],
  statusOrder: readonly string[],
): { status: string; items: T[] }[] {
  const byStatus = new Map<string, T[]>();
  for (const item of items) {
    if (!byStatus.has(item.status)) byStatus.set(item.status, []);
    byStatus.get(item.status)!.push(item);
  }
  const ordered = statusOrder
    .filter((status) => byStatus.has(status))
    .map((status) => ({ status, items: byStatus.get(status)! }));
  // Defensive: a status outside the known lifecycle order (shouldn't happen —
  // the DB's own CHECK constraint prevents it) still gets its own column
  // rather than silently dropping those items from the board.
  for (const [status, statusItems] of byStatus) {
    if (!statusOrder.includes(status)) ordered.push({ status, items: statusItems });
  }
  return ordered;
}
