import "server-only";
import { db } from "./db.ts";
import { roleAtLeast, type Role } from "../lib/roles.ts";
export type { Role } from "../lib/roles.ts";
export { roleAtLeast } from "../lib/roles.ts";

// Takes an already-authenticated userId, same convention as every other server/*.ts
// function here (api.ts resolves the session once via requireUser(), then passes
// user.id down) — this never re-derives the session itself.
//
// Public/anonymous visitors are never a workspace_members row — they are simply the
// absence of a session on a public-only route, handled by a separate dispatcher
// (later phase), never by this function.
export async function requireMember(
  userId: string,
  workspaceId: string,
  minRole?: Role,
) {
  const { rows } = await db().query(
    "SELECT role FROM workspace_members WHERE workspace_id=$1 AND user_id=$2",
    [workspaceId, userId],
  );
  if (!rows.length) throw Error("forbidden");
  const role = rows[0].role as Role;
  if (minRole && !roleAtLeast(role, minRole)) throw Error("forbidden");
  return { role, workspaceId };
}

// 002_shared_workspace.sql backfills a workspace for every user that already
// existed at migration time — it never runs again, so a user who signs up
// afterward needs the same bootstrap applied on their first login. Idempotent:
// a user who already has ANY membership (their own workspace, or later an invite
// into someone else's) gets no new workspace — the NOT EXISTS guard and the
// membership insert happen in one statement so there's no window where a
// workspace exists with no membership row pointing at it.
export async function ensureOwnWorkspace(userId: string, name: string) {
  await db().query(
    `WITH new_workspace AS (
       INSERT INTO workspaces(id, name, owner_user_id)
       SELECT gen_random_uuid(), $2, $1
       WHERE NOT EXISTS (SELECT 1 FROM workspace_members WHERE user_id=$1)
       RETURNING id
     )
     INSERT INTO workspace_members(workspace_id, user_id, role)
     SELECT id, $1, 'admin' FROM new_workspace`,
    [userId, name],
  );
}

// The single workspace a user belongs to as admin (today's single-tenant shape,
// backfilled by 002_shared_workspace.sql or ensureOwnWorkspace() above). Used by
// the publish path until multi-workspace membership UI exists.
export async function ownWorkspaceId(userId: string) {
  const { rows } = await db().query(
    "SELECT workspace_id FROM workspace_members WHERE user_id=$1 AND role='admin' ORDER BY created_at ASC LIMIT 1",
    [userId],
  );
  if (!rows.length) throw Error("forbidden");
  return rows[0].workspace_id as string;
}
