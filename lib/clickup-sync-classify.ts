// Pure three-way comparison, deliberately separate from server/clickup-sync.ts (DB-
// coupled) so this decision logic stays directly unit-testable. Compares the last
// synced baseline against ClickUp's current value and the app's current value for
// one field on one task, distinguishing "nothing else touched it" (clean sync
// candidate) from "both sides changed but happened to land on the same value"
// (converged — update the baseline, no conflict) from a genuine conflict.
export type SyncClassification = "no_change" | "clean_sync" | "conflict" | "converged";

function sameValue(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function classifySync(
  lastSyncedClickupValue: unknown,
  lastSyncedAppValue: unknown,
  clickupNow: unknown,
  appNow: unknown,
): SyncClassification {
  if (sameValue(clickupNow, lastSyncedClickupValue)) return "no_change";
  if (sameValue(appNow, lastSyncedAppValue)) return "clean_sync";
  if (sameValue(appNow, clickupNow)) return "converged";
  return "conflict";
}
