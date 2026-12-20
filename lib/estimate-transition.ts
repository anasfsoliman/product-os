// Pure decision logic for the one approved automation exception (PRD §7):
// Pending estimation -> Pending timeline, once all applicable estimates are
// complete AND confirmed. Kept separate from server/estimates.ts (db()-coupled)
// so this rule is directly unit-tested.
export type EstimateState = {
  status: string;
  estimateDesignDays: number | null;
  estimateEngineeringDays: number | null;
  estimateDesignNa: boolean;
  estimateEngineeringNa: boolean;
  estimateConfirmed: boolean;
};

// Complete means every applicable discipline has either a confirmed number or
// is explicitly marked not-applicable — a partial estimate never triggers this.
export function estimatesComplete(s: EstimateState) {
  return (
    (s.estimateDesignNa || s.estimateDesignDays !== null) &&
    (s.estimateEngineeringNa || s.estimateEngineeringDays !== null)
  );
}

// Never moves any other status backward or forward — returns null when no
// transition applies, including when the record isn't in Pending estimation
// at all (later-stage work never gets pulled back by a later estimate edit).
export function nextStatusAfterEstimateSave(s: EstimateState): string | null {
  if (s.status !== "Pending estimation") return null;
  if (!s.estimateConfirmed) return null;
  if (!estimatesComplete(s)) return null;
  return "Pending timeline";
}
