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

// Consumes any pending invites for this email into real memberships. Called
// BEFORE ensureOwnWorkspace() on every login, so an invited user joins the
// workspace they were actually invited into instead of always getting a
// brand-new workspace of their own — without this, there was no way to
// invite a second PM into an existing shared workspace at all. Idempotent:
// ON CONFLICT on the (workspace_id,user_id) primary key means a repeated
// login never double-inserts; the invite rows are deleted once consumed.
export async function consumePendingInvites(userId: string, email: string) {
  const normalized = email.toLowerCase();
  await db().query(
    `INSERT INTO workspace_members(workspace_id, user_id, role)
     SELECT workspace_id, $1, role FROM workspace_invites WHERE email=$2
     ON CONFLICT (workspace_id, user_id) DO NOTHING`,
    [userId, normalized],
  );
  await db().query("DELETE FROM workspace_invites WHERE email=$1", [normalized]);
}

// 002_shared_workspace.sql backfills a workspace for every user that already
// existed at migration time — it never runs again, so a user who signs up
// afterward needs the same bootstrap applied on their first login. Idempotent:
// a user who already has ANY membership (their own workspace, or an invite into
// someone else's just consumed above) gets no new workspace — the NOT EXISTS
// guard and the membership insert happen in one statement so there's no window
// where a workspace exists with no membership row pointing at it.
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

// The workspace a user belongs to — their own (as admin, via ensureOwnWorkspace)
// or one they were invited into at any role (consumePendingInvites). Not
// role-filtered: an invited PM/contributor has no "own" workspace at all, only
// a membership in someone else's, and every page that calls this needs that to
// resolve too. Picks the earliest membership if someone is ever in more than
// one — real multi-workspace selection UI is a known, documented gap.
export async function ownWorkspaceId(userId: string) {
  const { rows } = await db().query(
    "SELECT workspace_id FROM workspace_members WHERE user_id=$1 ORDER BY created_at ASC LIMIT 1",
    [userId],
  );
  if (!rows.length) throw Error("forbidden");
  return rows[0].workspace_id as string;
}
