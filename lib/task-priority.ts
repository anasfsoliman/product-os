/** Stable display ordering; never writes or changes saved manual ranks. */
export function prioritySorted<T extends { priority: string }>(tasks: T[], priorities?: Record<string, string>): T[] {
  const rank = (value: string) => {
    const normalized = value.trim().toUpperCase();
    const numeric = /^P([1-9]\d*)$/.exec(normalized);
    if (numeric) return Number(numeric[1]);
    for (const [label, score] of [["High", 1], ["Medium", 2], ["Low", 3]] as const) {
      if (normalized === label.toUpperCase() || (priorities?.[label] && value === priorities[label])) return score;
    }
    return Number.POSITIVE_INFINITY;
  };
  return [...tasks].sort((a,b) => rank(a.priority) - rank(b.priority));
}
