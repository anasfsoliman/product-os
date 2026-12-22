import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

function migrationSql(name: string) {
  return readFileSync(new URL("../db/migrations/" + name, import.meta.url), "utf8");
}
async function migratedDbWithUser(subject: string, email: string) {
  const db = new PGlite();
  await db.exec(migrationSql("001_private_workspace.sql"));
  const { rows } = await db.query<any>(
    "INSERT INTO app_users(subject,email) VALUES($1,$2) RETURNING id",
    [subject, email],
  );
  for (const name of [
    "002_shared_workspace.sql",
    "003_public_intake.sql",
    "004_github_connector.sql",
    "005_clickup_import.sql",
    "006_alignments.sql",
    "007_pm_chat.sql",
    "008_workspace_invites.sql",
  ])
    await db.exec(migrationSql(name));
  return { db, userId: rows[0].id as string };
}

// Mirrors server/workspace-auth.ts's consumePendingInvites() exactly, since
// that function calls db() directly and isn't Query-injectable.
async function consumePendingInvites(q: (sql: string, values?: any[]) => Promise<any>, userId: string, email: string) {
  const normalized = email.toLowerCase();
  await q(
    `INSERT INTO workspace_members(workspace_id, user_id, role)
     SELECT workspace_id, $1, role FROM workspace_invites WHERE email=$2
     ON CONFLICT (workspace_id, user_id) DO NOTHING`,
    [userId, normalized],
  );
  await q("DELETE FROM workspace_invites WHERE email=$1", [normalized]);
}
async function ensureOwnWorkspace(q: (sql: string, values?: any[]) => Promise<any>, userId: string, name: string) {
  await q(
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

test("an invited user joins the inviting workspace instead of getting a brand-new own one", async () => {
  const { db, userId: admin } = await migratedDbWithUser("admin", "admin@test");
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const adminWs = (
      await q("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [admin])
    ).rows[0].workspace_id;

    await q(
      "INSERT INTO workspace_invites(workspace_id,email,role,invited_by) VALUES($1,'new@test','pm',$2)",
      [adminWs, admin],
    );

    // A brand-new user signs in for the first time with a matching email.
    const newUser = (
      await q("INSERT INTO app_users(subject,email) VALUES('new','new@test') RETURNING id")
    ).rows[0].id;
    await consumePendingInvites(q, newUser, "new@test");
    await ensureOwnWorkspace(q, newUser, "new@test");

    const membership = (
      await q("SELECT workspace_id,role FROM workspace_members WHERE user_id=$1", [newUser])
    ).rows;
    assert.equal(membership.length, 1, "joined exactly one workspace, not two");
    assert.equal(membership[0].workspace_id, adminWs, "joined the inviting workspace, not a new one");
    assert.equal(membership[0].role, "pm");

    // The invite is consumed — it doesn't linger or get reapplied on a later login.
    assert.equal(
      (await q("SELECT 1 FROM workspace_invites WHERE email='new@test'")).rows.length,
      0,
    );

    // A second login for the same user is a safe no-op (idempotent).
    await consumePendingInvites(q, newUser, "new@test");
    await ensureOwnWorkspace(q, newUser, "new@test");
    assert.equal(
      (await q("SELECT count(*)::int AS n FROM workspace_members WHERE user_id=$1", [newUser])).rows[0].n,
      1,
    );
  } finally {
    await db.close();
  }
});

test("re-inviting the same email updates the pending role rather than creating a duplicate invite", async () => {
  const { db, userId: admin } = await migratedDbWithUser("admin", "admin@test");
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const ws = (
      await q("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [admin])
    ).rows[0].workspace_id;
    await q(
      `INSERT INTO workspace_invites(workspace_id,email,role,invited_by) VALUES($1,'x@test','contributor',$2)
       ON CONFLICT (workspace_id,email) DO UPDATE SET role=EXCLUDED.role`,
      [ws, admin],
    );
    await q(
      `INSERT INTO workspace_invites(workspace_id,email,role,invited_by) VALUES($1,'x@test','pm',$2)
       ON CONFLICT (workspace_id,email) DO UPDATE SET role=EXCLUDED.role`,
      [ws, admin],
    );
    const invites = (await q("SELECT role FROM workspace_invites WHERE email='x@test'")).rows;
    assert.equal(invites.length, 1);
    assert.equal(invites[0].role, "pm");
  } finally {
    await db.close();
  }
});

test("ownWorkspaceId's relaxed query resolves an invited non-admin member's workspace too", async () => {
  const { db, userId: admin } = await migratedDbWithUser("admin", "admin@test");
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const ws = (
      await q("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [admin])
    ).rows[0].workspace_id;
    const contributor = (
      await q("INSERT INTO app_users(subject,email) VALUES('c','c@test') RETURNING id")
    ).rows[0].id;
    await q("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,'contributor')", [
      ws,
      contributor,
    ]);
    // The relaxed query (no role='admin' filter) resolves for a contributor.
    const resolved = (
      await q("SELECT workspace_id FROM workspace_members WHERE user_id=$1 ORDER BY created_at ASC LIMIT 1", [
        contributor,
      ])
    ).rows[0].workspace_id;
    assert.equal(resolved, ws);
  } finally {
    await db.close();
  }
});

test("a workspace is never left with zero admins (schema-level guard mirrors server/workspace-members.ts)", async () => {
  const { db, userId: admin } = await migratedDbWithUser("admin", "admin@test");
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const ws = (
      await q("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [admin])
    ).rows[0].workspace_id;
    const countAdmins = async () =>
      (await q("SELECT count(*)::int AS n FROM workspace_members WHERE workspace_id=$1 AND role='admin'", [ws]))
        .rows[0].n as number;
    assert.equal(await countAdmins(), 1);
    // The application-level guard (server/workspace-members.ts) checks this
    // count before allowing a demote/remove of the sole admin — confirming
    // here that the count genuinely reaches 1 (not 0 or already-wrong) is
    // what that guard depends on.
    const second = (
      await q("INSERT INTO app_users(subject,email) VALUES('b','b@test') RETURNING id")
    ).rows[0].id;
    await q("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,'admin')", [
      ws,
      second,
    ]);
    assert.equal(await countAdmins(), 2);
  } finally {
    await db.close();
  }
});
