// No "server-only" tag: like persistence.ts, this is a pure query-contract helper
// (takes an injected Query callback, never calls db()/cookies() itself), kept
// directly unit-testable the same way saveWorkspace/claimProposal are.
import type { Query } from "./persistence.ts";

// Every mutable shared entity table gets a `version integer` + `updated_at` column
// and goes through this one helper, instead of a bespoke version-check per table.
// Table names are never derived from user input: callers always pass a literal from
// this allowlist, so the interpolation below carries no SQL-injection surface.
const ENTITY_TABLES = new Set([
  "backlog_requests",
  "roadmap_features",
  "projects",
  "project_tasks",
]);
export type EntityTable = "backlog_requests" | "roadmap_features" | "projects" | "project_tasks";

export async function updateVersioned(
  query: Query,
  table: EntityTable,
  id: string,
  expectedVersion: number,
  set: Record<string, unknown>,
) {
  if (!ENTITY_TABLES.has(table)) throw Error("invalid_entity_table");
  const cols = Object.keys(set);
  if (!cols.length) throw Error("invalid_request");
  const assignments = cols.map((c, i) => `${c}=$${i + 3}`).join(",");
  const result = await query(
    `UPDATE ${table} SET ${assignments}, version=version+1, updated_at=now() WHERE id=$1 AND version=$2 RETURNING version`,
    [id, expectedVersion, ...cols.map((c) => set[c])],
  );
  // A stale proposal/edit requires refreshed review, never a silent overwrite.
  if (!result.rows.length) throw Error("stale_target");
  return result.rows[0].version as number;
}

// Counterpart to updateVersioned for approval-gated record creation: the caller
// has already put every needed column (including the workspace/project scoping
// column) into `set` — this helper only guards the table-name allowlist and runs
// the insert, returning the new row's id/version the same shape updateVersioned
// returns its version in.
export async function insertEntity(
  query: Query,
  table: EntityTable,
  set: Record<string, unknown>,
) {
  if (!ENTITY_TABLES.has(table)) throw Error("invalid_entity_table");
  const cols = Object.keys(set);
  if (!cols.length) throw Error("invalid_request");
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(",");
  const result = await query(
    `INSERT INTO ${table}(${cols.join(",")}) VALUES(${placeholders}) RETURNING id, version`,
    cols.map((c) => set[c]),
  );
  return result.rows[0] as { id: string; version: number };
}
