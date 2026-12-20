import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

function migrationSql(name: string) {
  return readFileSync(new URL("../db/migrations/" + name, import.meta.url), "utf8");
}

test("003 migration: public rate limiting, display_name, Uncategorized fallback, routing rules", async () => {
  const db = new PGlite();
  try {
    await db.exec(migrationSql("001_private_workspace.sql"));
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    // Users must exist before 002 runs so its one-time workspace backfill covers
    // them (mirrors server/auth.ts's ensureOwnWorkspace(), which re-applies the
    // same bootstrap on every login for users created after migration time).
    // display_name is added by 003 itself, so it can't be set on this insert yet.
    const a = (
      await q("INSERT INTO app_users(subject,email) VALUES('a','a@test') RETURNING id")
    ).rows[0].id;
    const pm2 = (
      await q("INSERT INTO app_users(subject,email) VALUES('b','b@test') RETURNING id")
    ).rows[0].id;
    await db.exec(migrationSql("002_shared_workspace.sql"));
    await db.exec(migrationSql("003_public_intake.sql"));
    await q("UPDATE app_users SET display_name='Alex PM' WHERE id=$1", [a]);

    const ws = (
      await q("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [a])
    ).rows[0].workspace_id;

    // Public rate limiting mirrors rate_limits' upsert-and-count shape.
    await q(
      "INSERT INTO public_rate_limits(bucket_key,operation,bucket,count) VALUES('h1','intake',1,1) ON CONFLICT(bucket_key,operation,bucket) DO UPDATE SET count=public_rate_limits.count+1 RETURNING count",
    );
    const bumped = await q(
      "INSERT INTO public_rate_limits(bucket_key,operation,bucket,count) VALUES('h1','intake',1,1) ON CONFLICT(bucket_key,operation,bucket) DO UPDATE SET count=public_rate_limits.count+1 RETURNING count",
    );
    assert.equal(bumped.rows[0].count, 2);

    // An unmatched intake lands as 'Uncategorized', not an invented real category.
    const req = await q(
      `INSERT INTO backlog_requests(workspace_id,title,requester_name,requesting_team,category,origin,status)
       VALUES($1,'Title','Requester','Ops','Uncategorized','public_form','Pending alignment') RETURNING id,reference`,
      [ws],
    );
    assert.ok(req.rows[0].reference.startsWith("REQ-"));
    await assert.rejects(() =>
      q(
        `INSERT INTO backlog_requests(workspace_id,title,requester_name,requesting_team,category,origin,status)
         VALUES($1,'Title','Requester','Ops','Invented','public_form','Pending alignment')`,
        [ws],
      ),
    );

    // Routing rules: priority order determines the first match; a specific team
    // pattern and a catch-all (null pattern) can coexist.
    await q(
      "INSERT INTO intake_routing_rules(workspace_id,requesting_team_pattern,category,assignee_user_id,priority) VALUES($1,'Ops','Internal tools',$2,0)",
      [ws, a],
    );
    await q(
      "INSERT INTO intake_routing_rules(workspace_id,requesting_team_pattern,category,assignee_user_id,priority) VALUES($1,NULL,'Admin',$2,10)",
      [ws, pm2],
    );
    const rules = (
      await q(
        "SELECT requesting_team_pattern,category,assignee_user_id FROM intake_routing_rules WHERE workspace_id=$1 ORDER BY priority ASC",
        [ws],
      )
    ).rows;
    const match = (team: string) =>
      rules.find(
        (r: any) =>
          !r.requesting_team_pattern ||
          r.requesting_team_pattern.toLowerCase() === team.toLowerCase(),
      );
    assert.equal(match("ops").category, "Internal tools");
    assert.equal(match("Design").category, "Admin");

    await q("INSERT INTO intake_default_pm(workspace_id,assignee_user_id) VALUES($1,$2)", [
      ws,
      a,
    ]);
    await assert.rejects(() =>
      q("INSERT INTO intake_default_pm(workspace_id,assignee_user_id) VALUES($1,$2)", [ws, pm2]),
    );
  } finally {
    await db.close();
  }
});

test("new users after migration time still get a workspace (ensureOwnWorkspace's SQL shape)", async () => {
  const db = new PGlite();
  try {
    await db.exec(migrationSql("001_private_workspace.sql"));
    await db.exec(migrationSql("002_shared_workspace.sql"));
    await db.exec(migrationSql("003_public_intake.sql"));
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    // No users existed when 002's one-time backfill ran — this user is "new"
    // exactly like a real post-migration signup.
    const c = (
      await q("INSERT INTO app_users(subject,email) VALUES('c','c@test') RETURNING id")
    ).rows[0].id;
    assert.equal(
      (await q("SELECT 1 FROM workspace_members WHERE user_id=$1", [c])).rows.length,
      0,
    );
    // server/workspace-auth.ts's ensureOwnWorkspace(), inlined here since it calls
    // db() directly and isn't Query-injectable.
    await q(
      `WITH new_workspace AS (
         INSERT INTO workspaces(id, name, owner_user_id)
         SELECT gen_random_uuid(), $2, $1
         WHERE NOT EXISTS (SELECT 1 FROM workspace_members WHERE user_id=$1)
         RETURNING id
       )
       INSERT INTO workspace_members(workspace_id, user_id, role)
       SELECT id, $1, 'admin' FROM new_workspace`,
      [c, "c@test"],
    );
    const membership = (
      await q("SELECT role FROM workspace_members WHERE user_id=$1", [c])
    ).rows;
    assert.equal(membership.length, 1);
    assert.equal(membership[0].role, "admin");
    // Idempotent: re-running (e.g. a second login) creates no second workspace.
    await q(
      `WITH new_workspace AS (
         INSERT INTO workspaces(id, name, owner_user_id)
         SELECT gen_random_uuid(), $2, $1
         WHERE NOT EXISTS (SELECT 1 FROM workspace_members WHERE user_id=$1)
         RETURNING id
       )
       INSERT INTO workspace_members(workspace_id, user_id, role)
       SELECT id, $1, 'admin' FROM new_workspace`,
      [c, "c@test"],
    );
    assert.equal(
      (await q("SELECT count(*)::int AS n FROM workspace_members WHERE user_id=$1", [c])).rows[0]
        .n,
      1,
    );
  } finally {
    await db.close();
  }
});
