import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

// server/saved-views.ts is "server-only" and can't be imported into a test
// (matches this repo's established convention — see tests/record-lifecycle.test.ts).
// These replicate its exact SQL by hand against a real schema.

function migrationSql(name: string) {
  return readFileSync(new URL("../db/migrations/" + name, import.meta.url), "utf8");
}

async function migratedDbWithUsers() {
  const db = new PGlite();
  await db.exec(migrationSql("001_private_workspace.sql"));
  const a = (
    await db.query<any>("INSERT INTO app_users(subject,email) VALUES('a','a@test') RETURNING id")
  ).rows[0].id;
  const b = (
    await db.query<any>("INSERT INTO app_users(subject,email) VALUES('b','b@test') RETURNING id")
  ).rows[0].id;
  for (const name of [
    "002_shared_workspace.sql",
    "003_public_intake.sql",
    "004_github_connector.sql",
    "005_clickup_import.sql",
    "006_alignments.sql",
    "007_pm_chat.sql",
    "008_workspace_invites.sql",
    "009_record_lifecycle.sql",
    "010_saved_views.sql",
  ])
    await db.exec(migrationSql(name));
  return { db, a, b };
}

test("010 migration: 'page' is restricted to the 3 real view pages", async () => {
  const { db, a } = await migratedDbWithUsers();
  try {
    const ws = (
      await db.query<any>("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [a])
    ).rows[0].workspace_id;
    await assert.rejects(() =>
      db.query(
        "INSERT INTO saved_views(workspace_id,user_id,page,name,query_string) VALUES($1,$2,'kanban','x','q=1')",
        [ws, a],
      ),
    );
    await db.query(
      "INSERT INTO saved_views(workspace_id,user_id,page,name,query_string) VALUES($1,$2,'backlog','x','q=1')",
      [ws, a],
    );
    assert.equal(
      (await db.query<any>("SELECT count(*)::int AS n FROM saved_views")).rows[0].n,
      1,
    );
  } finally {
    await db.close();
  }
});

test("saving under an existing name replaces it (same convention as server/saved-views.ts's ON CONFLICT DO UPDATE)", async () => {
  const { db, a } = await migratedDbWithUsers();
  try {
    const ws = (
      await db.query<any>("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [a])
    ).rows[0].workspace_id;
    const upsert = (queryString: string) =>
      db.query<any>(
        `INSERT INTO saved_views(workspace_id,user_id,page,name,query_string)
         VALUES($1,$2,'backlog','My view',$3)
         ON CONFLICT (user_id,page,name) DO UPDATE SET query_string=EXCLUDED.query_string
         RETURNING id`,
        [ws, a, queryString],
      );
    const first = (await upsert("status=Planned")).rows[0];
    const second = (await upsert("status=Delivered")).rows[0];
    assert.equal(first.id, second.id);
    const rows = (
      await db.query<any>("SELECT query_string FROM saved_views WHERE user_id=$1", [a])
    ).rows;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].query_string, "status=Delivered");
  } finally {
    await db.close();
  }
});

test("saved views are private per-user: another user's saved view is invisible to a user-scoped query", async () => {
  const { db, a, b } = await migratedDbWithUsers();
  try {
    const wsA = (
      await db.query<any>("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [a])
    ).rows[0].workspace_id;
    await db.query(
      "INSERT INTO saved_views(workspace_id,user_id,page,name,query_string) VALUES($1,$2,'backlog','Mine','q=1')",
      [wsA, a],
    );
    const visibleToB = (
      await db.query<any>(
        "SELECT id FROM saved_views WHERE user_id=$1 AND workspace_id=$2 AND page='backlog'",
        [b, wsA],
      )
    ).rows;
    assert.equal(visibleToB.length, 0);
    const visibleToA = (
      await db.query<any>(
        "SELECT id FROM saved_views WHERE user_id=$1 AND workspace_id=$2 AND page='backlog'",
        [a, wsA],
      )
    ).rows;
    assert.equal(visibleToA.length, 1);
  } finally {
    await db.close();
  }
});

test("removal is scoped to user_id — one user can never delete another's saved view even by id", async () => {
  const { db, a, b } = await migratedDbWithUsers();
  try {
    const wsA = (
      await db.query<any>("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [a])
    ).rows[0].workspace_id;
    const view = (
      await db.query<any>(
        "INSERT INTO saved_views(workspace_id,user_id,page,name,query_string) VALUES($1,$2,'backlog','Mine','q=1') RETURNING id",
        [wsA, a],
      )
    ).rows[0];
    const deletedByB = await db.query(
      "DELETE FROM saved_views WHERE id=$1 AND user_id=$2 AND workspace_id=$3",
      [view.id, b, wsA],
    );
    assert.equal(deletedByB.rowCount, 0);
    const stillThere = (
      await db.query<any>("SELECT id FROM saved_views WHERE id=$1", [view.id])
    ).rows;
    assert.equal(stillThere.length, 1);
    const deletedByA = await db.query(
      "DELETE FROM saved_views WHERE id=$1 AND user_id=$2 AND workspace_id=$3",
      [view.id, a, wsA],
    );
    assert.equal(deletedByA.rowCount, 1);
  } finally {
    await db.close();
  }
});
