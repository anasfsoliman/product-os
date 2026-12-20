import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

async function migrated() {
  const db = new PGlite();
  for (const name of [
    "001_private_workspace.sql",
    "002_shared_workspace.sql",
    "003_public_intake.sql",
  ]) {
    await db.exec(
      readFileSync(new URL("../db/migrations/" + name, import.meta.url), "utf8"),
    );
  }
  return db;
}

test("003 migration: public rate limiting, display_name, Uncategorized fallback, routing rules", async () => {
  const db = await migrated();
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const a = (
      await q("INSERT INTO app_users(subject,email,display_name) VALUES('a','a@test','Alex PM') RETURNING id")
    ).rows[0].id;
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
    const pm2 = (
      await q("INSERT INTO app_users(subject,email) VALUES('b','b@test') RETURNING id")
    ).rows[0].id;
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
