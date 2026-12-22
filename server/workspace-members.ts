import "server-only";
import { z } from "zod";
import { db, audit } from "./db.ts";
import { requireMember } from "./workspace-auth.ts";

export async function listMembers(user: string, workspaceId: string) {
  await requireMember(user, workspaceId);
  const { rows } = await db().query(
    `SELECT wm.user_id, wm.role, wm.created_at, u.email, u.display_name
     FROM workspace_members wm JOIN app_users u ON u.id = wm.user_id
     WHERE wm.workspace_id=$1 ORDER BY wm.created_at ASC`,
    [workspaceId],
  );
  return rows;
}

export async function listInvites(user: string, workspaceId: string) {
  await requireMember(user, workspaceId, "admin");
  const { rows } = await db().query(
    "SELECT id, email, role, created_at FROM workspace_invites WHERE workspace_id=$1 ORDER BY created_at ASC",
    [workspaceId],
  );
  return rows;
}

const InviteInput = z
  .object({
    workspaceId: z.string().uuid(),
    email: z.string().email().max(320),
    role: z.enum(["admin", "pm", "contributor"]),
  })
  .strict();

// Admin-only. An invite is keyed by email, not a user id — the invitee may
// never have signed in before (no app_users row to point at yet). It's
// consumed into a real workspace_members row the next time that email signs
// in (server/workspace-auth.ts's consumePendingInvites).
export async function createInvite(user: string, body: unknown) {
  const input = InviteInput.parse(body);
  await requireMember(user, input.workspaceId, "admin");
  const email = input.email.toLowerCase();
  const { rows } = await db().query(
    `INSERT INTO workspace_invites(workspace_id, email, role, invited_by)
     VALUES($1,$2,$3,$4)
     ON CONFLICT (workspace_id, email) DO UPDATE SET role=EXCLUDED.role
     RETURNING id`,
    [input.workspaceId, email, input.role, user],
  );
  await audit(user, "workspace.invite.created", {
    workspaceId: input.workspaceId,
    email,
    role: input.role,
  });
  return { id: rows[0].id };
}

const RevokeInviteInput = z
  .object({ workspaceId: z.string().uuid(), inviteId: z.string().uuid() })
  .strict();
export async function revokeInvite(user: string, body: unknown) {
  const input = RevokeInviteInput.parse(body);
  await requireMember(user, input.workspaceId, "admin");
  const { rowCount } = await db().query(
    "DELETE FROM workspace_invites WHERE id=$1 AND workspace_id=$2",
    [input.inviteId, input.workspaceId],
  );
  if (!rowCount) throw Error("not_found");
  await audit(user, "workspace.invite.revoked", { workspaceId: input.workspaceId, inviteId: input.inviteId });
  return { revoked: true };
}

const UpdateRoleInput = z
  .object({
    workspaceId: z.string().uuid(),
    memberUserId: z.string().uuid(),
    role: z.enum(["admin", "pm", "contributor"]),
  })
  .strict();

async function countAdmins(workspaceId: string) {
  const { rows } = await db().query(
    "SELECT count(*)::int AS n FROM workspace_members WHERE workspace_id=$1 AND role='admin'",
    [workspaceId],
  );
  return rows[0].n as number;
}

// Never leaves a workspace with zero admins — demoting the last admin would
// lock everyone out of membership management (no one left who could invite,
// remove, or promote anyone else back).
export async function updateMemberRole(user: string, body: unknown) {
  const input = UpdateRoleInput.parse(body);
  await requireMember(user, input.workspaceId, "admin");
  const { rows } = await db().query(
    "SELECT role FROM workspace_members WHERE workspace_id=$1 AND user_id=$2",
    [input.workspaceId, input.memberUserId],
  );
  if (!rows.length) throw Error("not_found");
  if (rows[0].role === "admin" && input.role !== "admin" && (await countAdmins(input.workspaceId)) <= 1)
    throw Error("last_admin_required");
  await db().query(
    "UPDATE workspace_members SET role=$3 WHERE workspace_id=$1 AND user_id=$2",
    [input.workspaceId, input.memberUserId, input.role],
  );
  await audit(user, "workspace.member.role_changed", {
    workspaceId: input.workspaceId,
    memberUserId: input.memberUserId,
    role: input.role,
  });
  return { saved: true };
}

const RemoveMemberInput = z
  .object({ workspaceId: z.string().uuid(), memberUserId: z.string().uuid() })
  .strict();
export async function removeMember(user: string, body: unknown) {
  const input = RemoveMemberInput.parse(body);
  await requireMember(user, input.workspaceId, "admin");
  const { rows } = await db().query(
    "SELECT role FROM workspace_members WHERE workspace_id=$1 AND user_id=$2",
    [input.workspaceId, input.memberUserId],
  );
  if (!rows.length) throw Error("not_found");
  if (rows[0].role === "admin" && (await countAdmins(input.workspaceId)) <= 1)
    throw Error("last_admin_required");
  await db().query("DELETE FROM workspace_members WHERE workspace_id=$1 AND user_id=$2", [
    input.workspaceId,
    input.memberUserId,
  ]);
  await audit(user, "workspace.member.removed", {
    workspaceId: input.workspaceId,
    memberUserId: input.memberUserId,
  });
  return { removed: true };
}
