// Pure alignment logic — live-resolution, timeline bucketing and present-mode
// pagination/grouping — kept separate from server/alignments.ts (db()-coupled)
// so this stays directly unit-testable.

export type LinkedRecordSnapshot = {
  title: string;
  description: string;
  status: string;
  confirmedDate: string | null;
} | null;

export type AlignmentItemRow = {
  id: string;
  titleOverride: string | null;
  descriptionOverride: string | null;
  statusLabelOverride: string | null;
  amountValue: number | null;
  amountCurrency: string | null;
};

export type ResolvedAlignmentItem = {
  id: string;
  title: string;
  description: string;
  statusLabel: string;
  confirmedDate: string | null;
  amountValue: number | null;
  amountCurrency: string | null;
};

// "override ?? current linked-record value" — the entire mechanism for approved
// updates flowing into a draft alignment automatically: no sync job, no extra
// write, just a live read evaluated at render/serve time.
export function resolveDisplayItem(
  item: AlignmentItemRow,
  linked: LinkedRecordSnapshot,
): ResolvedAlignmentItem {
  return {
    id: item.id,
    title: item.titleOverride ?? linked?.title ?? "Untitled",
    description: item.descriptionOverride ?? linked?.description ?? "",
    statusLabel: item.statusLabelOverride ?? linked?.status ?? "Not set",
    confirmedDate: linked?.confirmedDate ?? null,
    amountValue: item.amountValue,
    amountCurrency: item.amountCurrency,
  };
}

export type TimelineBucket = "early" | "mid" | "late" | "undated";

// Implementation default: days 1-10 / 11-20 / 21-end. Confirmed dates only —
// never an estimate/target field — so undated work never gets a fabricated slot.
export function bucketByDate(confirmedDate: string | null): TimelineBucket {
  if (!confirmedDate) return "undated";
  const day = new Date(confirmedDate + "T12:00:00Z").getUTCDate();
  return day <= 10 ? "early" : day <= 20 ? "mid" : "late";
}

export function groupByTimeline(items: ResolvedAlignmentItem[]) {
  const groups: Record<TimelineBucket, ResolvedAlignmentItem[]> = {
    early: [],
    mid: [],
    late: [],
    undated: [],
  };
  for (const item of items) groups[bucketByDate(item.confirmedDate)].push(item);
  return groups;
}

export function groupByStatus(items: ResolvedAlignmentItem[]) {
  const order: string[] = [];
  const byStatus = new Map<string, ResolvedAlignmentItem[]>();
  for (const item of items) {
    if (!byStatus.has(item.statusLabel)) {
      byStatus.set(item.statusLabel, []);
      order.push(item.statusLabel);
    }
    byStatus.get(item.statusLabel)!.push(item);
  }
  return order.map((status) => ({ status, items: byStatus.get(status)! }));
}

// Present mode: paginate by capacity rather than shrinking text or silently
// clipping. A status group whose rows exceed one page's capacity spans multiple
// slides (with a repeated "(1/2)"-style header applied by the UI layer), rather
// than ever being cut off.
export function chunk<T>(items: T[], capacity: number): T[][] {
  if (capacity <= 0) return [items];
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += capacity) pages.push(items.slice(i, i + capacity));
  return pages.length ? pages : [[]];
}
