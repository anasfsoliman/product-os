// Pure positioning logic for the Roadmap visual timeline alternative view
// (PRD §12: table-as-default is server/public-api.ts's publicRoadmap as
// rendered by app/roadmap/page.tsx today; this is the visual alternative).
// Confirmed target dates only — never an estimate/target field — matching the
// same "confirmed dates only" convention lib/alignment-resolve.ts's present-mode
// timeline already follows, so a feature with no confirmed date never gets a
// fabricated position on the axis.
export type TimelinePoint<T> = { item: T; positionPercent: number };

export type TimelineLayout<T> = {
  scheduled: TimelinePoint<T>[];
  unscheduled: T[];
  rangeStart: string | null;
  rangeEnd: string | null;
};

export function computeTimelinePositions<T extends { confirmedTargetDate: string | null }>(
  items: T[],
): TimelineLayout<T> {
  const unscheduled = items.filter((i) => !i.confirmedTargetDate);
  const dated = items.filter(
    (i): i is T & { confirmedTargetDate: string } => !!i.confirmedTargetDate,
  );
  if (!dated.length) return { scheduled: [], unscheduled, rangeStart: null, rangeEnd: null };

  const times = dated.map((i) => Date.parse(i.confirmedTargetDate + "T00:00:00Z"));
  const min = Math.min(...times);
  const max = Math.max(...times);
  const span = max - min;
  const scheduled = dated.map((item, i) => ({
    item,
    // Every item sharing the same single date (span === 0) centers at 50%
    // rather than dividing by zero.
    positionPercent: span === 0 ? 50 : ((times[i] - min) / span) * 100,
  }));
  return {
    scheduled,
    unscheduled,
    rangeStart: dated[times.indexOf(min)].confirmedTargetDate,
    rangeEnd: dated[times.indexOf(max)].confirmedTargetDate,
  };
}
