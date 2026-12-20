import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { classifySync } from "../lib/clickup-sync-classify.ts";

test("classifySync: unchanged ClickUp value is no_change even if the app also happens to differ from the old baseline", () => {
  assert.equal(classifySync("Open", "To do", "Open", "To do"), "no_change");
});

test("classifySync: ClickUp changed, app untouched since last sync -> clean_sync", () => {
  assert.equal(classifySync("Open", "Open", "In Progress", "Open"), "clean_sync");
});

test("classifySync: both sides changed to the SAME value -> converged, not a conflict", () => {
  assert.equal(
    classifySync("Open", "Open", "In Progress", "In Progress"),
    "converged",
  );
});

test("classifySync: both sides changed to DIFFERENT values -> conflict", () => {
  assert.equal(classifySync("Open", "Open", "In Progress", "Blocked"), "conflict");
});

test("classifySync: object/array values compare by deep value, not reference", () => {
  assert.equal(
    classifySync(["a"], ["a"], ["a", "b"], ["a"]),
    "clean_sync",
  );
});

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
  ])
    await db.exec(migrationSql(name));
  return { db, userId: rows[0].id as string };
}

test("005 migration: import config is unique per (team,list), task links are idempotent per task", async () => {
  const { db, userId: a } = await migratedDbWithUser("a", "a@test");
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const ws = (
      await q("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [a])
    ).rows[0].workspace_id;
    const config = (
      await q(
        `INSERT INTO clickup_import_configs(workspace_id,team_id,list_id,list_name,target_table,created_by)
         VALUES($1,'T1','L1','Backlog','backlog_requests',$2) RETURNING id`,
        [ws, a],
      )
    ).rows[0].id;
    // Re-saving the same (team,list) updates in place rather than duplicating.
    await q(
      `INSERT INTO clickup_import_configs(workspace_id,team_id,list_id,list_name,target_table,created_by)
       VALUES($1,'T1','L1','Backlog v2','backlog_requests',$2)
       ON CONFLICT(team_id,list_id) DO UPDATE SET list_name=EXCLUDED.list_name`,
      [ws, a],
    );
    assert.equal(
      (await q("SELECT count(*)::int AS n FROM clickup_import_configs")).rows[0].n,
      1,
    );
    assert.equal(
      (await q("SELECT list_name FROM clickup_import_configs WHERE id=$1", [config])).rows[0]
        .list_name,
      "Backlog v2",
    );

    const req = (
      await q(
        "INSERT INTO backlog_requests(workspace_id,title,requester_name,requesting_team,category) VALUES($1,'x','x','x','Uncategorized') RETURNING id",
        [ws],
      )
    ).rows[0].id;
    await q(
      "INSERT INTO clickup_task_links(import_config_id,clickup_task_id,app_record_id) VALUES($1,'task1',$2)",
      [config, req],
    );
    // The same task id can never link to two different records under one config.
    await assert.rejects(() =>
      q(
        "INSERT INTO clickup_task_links(import_config_id,clickup_task_id,app_record_id) VALUES($1,'task1',$2)",
        [config, req],
      ),
    );
  } finally {
    await db.close();
  }
});

test("005 migration: sync-state upsert preserves conflict_status reset on a fresh sync, and GitHub-linked records stay queryable from github_story_links", async () => {
  const { db, userId: a } = await migratedDbWithUser("a", "a@test");
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const ws = (
      await q("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [a])
    ).rows[0].workspace_id;
    const config = (
      await q(
        `INSERT INTO clickup_import_configs(workspace_id,team_id,list_id,list_name,target_table,created_by)
         VALUES($1,'T1','L1','Features','roadmap_features',$2) RETURNING id`,
        [ws, a],
      )
    ).rows[0].id;
    const feature = (
      await q("INSERT INTO roadmap_features(workspace_id,name) VALUES($1,'Feature Z') RETURNING id", [ws])
    ).rows[0].id;
    await q(
      "INSERT INTO clickup_task_links(import_config_id,clickup_task_id,app_record_id) VALUES($1,'task2',$2)",
      [config, feature],
    );
    await q(
      `INSERT INTO clickup_sync_state(import_config_id,clickup_task_id,app_record_id,app_field,last_synced_clickup_value,last_synced_app_value,conflict_status)
       VALUES($1,'task2',$2,'status','"Open"','"Open"','pending_review')`,
      [config, feature],
    );
    await q(
      `INSERT INTO clickup_sync_state(import_config_id,clickup_task_id,app_record_id,app_field,last_synced_clickup_value,last_synced_app_value)
       VALUES($1,'task2',$2,'status','"In Progress"','"In Progress"')
       ON CONFLICT(import_config_id,clickup_task_id,app_field) DO UPDATE SET
         last_synced_clickup_value=EXCLUDED.last_synced_clickup_value,
         last_synced_app_value=EXCLUDED.last_synced_app_value, conflict_status='none'`,
      [config, feature],
    );
    const state = (
      await q(
        "SELECT conflict_status, last_synced_clickup_value FROM clickup_sync_state WHERE import_config_id=$1 AND clickup_task_id='task2'",
        [config],
      )
    ).rows[0];
    assert.equal(state.conflict_status, "none");
    assert.equal(state.last_synced_clickup_value, "In Progress");

    // GitHub-story exclusion: once a record is linked, a sync routine can detect
    // this by querying github_story_links before ever touching its status field.
    const sourceRecord = (
      await q(
        "INSERT INTO source_records(owner_user_id,provider,external_id,title,visibility) VALUES($1,'github','issue:X','Title','shared') RETURNING id",
        [a],
      )
    ).rows[0].id;
    await q(
      "INSERT INTO github_story_links(source_record_id,linked_type,linked_id) VALUES($1,'feature',$2)",
      [sourceRecord, feature],
    );
    assert.equal(
      (
        await q(
          "SELECT 1 FROM github_story_links WHERE linked_type='feature' AND linked_id=$1",
          [feature],
        )
      ).rows.length,
      1,
    );
  } finally {
    await db.close();
  }
});
