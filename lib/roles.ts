// Pure role logic, deliberately separate from server/workspace-auth.ts (which pulls
// in next/headers via server/auth.ts) so it stays importable from plain unit tests,
// the same way lib/domain.ts and lib/delivery.ts hold logic server/*.ts composes.
export type Role = "admin" | "pm" | "contributor";
const RANK: Record<Role, number> = { contributor: 0, pm: 1, admin: 2 };
export function roleAtLeast(role: Role, min: Role) {
  return RANK[role] >= RANK[min];
}
