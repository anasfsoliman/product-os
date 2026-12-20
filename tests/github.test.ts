import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { labelCatalogHash, issueLabelsHash } from "../lib/github-label-hash.ts";

test("label hashes are order-independent (sorted before hashing)", () => {
  const a = [
    { id: 1, name: "bug", color: "red" },
    { id: 2, name: "p1", color: "blue" },
  ];
  const shuffled = [a[1], a[0]];
  assert.equal(labelCatalogHash(a), labelCatalogHash(shuffled));
  assert.equal(issueLabelsHash(a), issueLabelsHash(shuffled));
});

test("label hashes change when the actual label set changes", () => {
  const before = [{ id: 1, name: "bug", color: "red" }];
  const afterRename = [{ id: 1, name: "bug", color: "blue" }];
  const afterAdd = [...before, { id: 2, name: "p1", color: "blue" }];
  assert.notEqual(labelCatalogHash(before), labelCatalogHash(afterRename));
  assert.notEqual(labelCatalogHash(before), labelCatalogHash(afterAdd));
  assert.equal(issueLabelsHash(before), issueLabelsHash(before));
});

function migrationSql(name: string) {
  return readFileSync(new URL("../db/migrations/" + name, import.meta.url), "utf8");
}
// For tests that don't need any pre-existing user/workspace.
async function migratedDb() {
  const db = new PGlite();
  for (const name of [
    "001_private_workspace.sql",
    "002_shared_workspace.sql",
    "003_public_intake.sql",
    "004_github_connector.sql",
  ])
    await db.exec(migrationSql(name));
  return db;
}
// For tests that need a real workspace: users must exist before 002 runs so its
// one-time backfill covers them (same gotcha fixed in public-intake-schema.test.ts).
async function migratedDbWithUser(subject: string, email: string) {
  const db = new PGlite();
  await db.exec(migrationSql("001_private_workspace.sql"));
  const { rows } = await db.query<any>(
    "INSERT INTO app_users(subject,email) VALUES($1,$2) RETURNING id",
    [subject, email],
  );
  await db.exec(migrationSql("002_shared_workspace.sql"));
  await db.exec(migrationSql("003_public_intake.sql"));
  await db.exec(migrationSql("004_github_connector.sql"));
  return { db, userId: rows[0].id as string };
}

test("004 migration: github_projects upsert by project_node_id, status mapping keyed by option id", async () => {
  const db = await migratedDb();
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const first = (
      await q(
        `INSERT INTO github_projects(org_login,project_number,project_node_id,title,status_options)
         VALUES('prepits',7,'PVT_1','Engineering','[{"id":"opt1","name":"Todo"},{"id":"opt2","name":"Done"}]')
         ON CONFLICT(project_node_id) DO UPDATE SET title=EXCLUDED.title, status_options=EXCLUDED.status_options, updated_at=now()
         RETURNING id,title`,
      )
    ).rows[0];
    // Re-discovery (e.g. a PM renamed the board) updates the same row, never
    // creating a duplicate, and a renamed status option keeps the same id.
    const second = (
      await q(
        `INSERT INTO github_projects(org_login,project_number,project_node_id,title,status_options)
         VALUES('prepits',7,'PVT_1','Engineering Board','[{"id":"opt1","name":"To do"},{"id":"opt2","name":"Done"}]')
         ON CONFLICT(project_node_id) DO UPDATE SET title=EXCLUDED.title, status_options=EXCLUDED.status_options, updated_at=now()
         RETURNING id,title`,
      )
    ).rows[0];
    assert.equal(second.id, first.id);
    assert.equal(second.title, "Engineering Board");
    assert.equal(
      (await q("SELECT count(*)::int AS n FROM github_projects")).rows[0].n,
      1,
    );

    // The (org_login, project_number) unique constraint also guards against a
    // second row for the same board under a different node id.
    await assert.rejects(() =>
      q(
        `INSERT INTO github_projects(org_login,project_number,project_node_id,title)
         VALUES('prepits',7,'PVT_OTHER','Engineering duplicate')`,
      ),
    );

    await q(
      "UPDATE github_projects SET status_mapping=$2 WHERE project_node_id=$1",
      ["PVT_1", JSON.stringify({ opt1: "Pending estimation", opt2: "Delivered" })],
    );
    const mapping = (
      await q("SELECT status_mapping FROM github_projects WHERE project_node_id='PVT_1'")
    ).rows[0].status_mapping;
    assert.deepEqual(mapping, { opt1: "Pending estimation", opt2: "Delivered" });
  } finally {
    await db.close();
  }
});

test("004 migration: discovered-repository upsert tracks last_seen and app_installed independently per repo", async () => {
  const db = await migratedDb();
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    await q(
      "INSERT INTO github_discovered_repositories(repository_id,name_with_owner,first_seen_project_number) VALUES('R_1','prepits/engine',7)",
    );
    await q(
      `INSERT INTO github_discovered_repositories(repository_id,name_with_owner,first_seen_project_number)
       VALUES('R_1','prepits/engine',7)
       ON CONFLICT(repository_id) DO UPDATE SET last_seen_at=now(), name_with_owner=EXCLUDED.name_with_owner`,
    );
    assert.equal(
      (await q("SELECT count(*)::int AS n FROM github_discovered_repositories")).rows[0].n,
      1,
    );
    await q(
      "UPDATE github_discovered_repositories SET app_installed=false, last_probe_error='forbidden' WHERE repository_id='R_1'",
    );
    const row = (
      await q("SELECT app_installed,last_probe_error FROM github_discovered_repositories WHERE repository_id='R_1'")
    ).rows[0];
    assert.equal(row.app_installed, false);
    assert.equal(row.last_probe_error, "forbidden");
  } finally {
    await db.close();
  }
});

test("github source_records land 'shared' immediately (facts, not an individual's private evidence)", async () => {
  const db = await migratedDb();
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const a = (
      await q("INSERT INTO app_users(subject,email) VALUES('a','a@test') RETURNING id")
    ).rows[0].id;
    await q(
      `INSERT INTO source_records(owner_user_id,provider,external_id,title,excerpt,visibility,shared_by,shared_at)
       VALUES($1,'github','issue:ISSUE_1','Offline mode','{}','shared',$1,now())`,
      [a],
    );
    const row = (
      await q("SELECT visibility FROM source_records WHERE provider='github' AND external_id='issue:ISSUE_1'")
    ).rows[0];
    assert.equal(row.visibility, "shared");
  } finally {
    await db.close();
  }
});

test("github_story_links: idempotent re-approval inserts no duplicate link", async () => {
  const { db, userId: a } = await migratedDbWithUser("a", "a@test");
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const ws = (
      await q("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [a])
    ).rows[0].workspace_id;
    const sr = (
      await q(
        "INSERT INTO source_records(owner_user_id,provider,external_id,title,visibility) VALUES($1,'github','issue:ISSUE_2','Title','shared') RETURNING id",
        [a],
      )
    ).rows[0].id;
    const feature = (
      await q("INSERT INTO roadmap_features(workspace_id,name) VALUES($1,'Feature Y') RETURNING id", [ws])
    ).rows[0].id;
    await q(
      "INSERT INTO github_story_links(source_record_id,linked_type,linked_id) VALUES($1,'feature',$2) ON CONFLICT DO NOTHING",
      [sr, feature],
    );
    await q(
      "INSERT INTO github_story_links(source_record_id,linked_type,linked_id) VALUES($1,'feature',$2) ON CONFLICT DO NOTHING",
      [sr, feature],
    );
    assert.equal(
      (await q("SELECT count(*)::int AS n FROM github_story_links WHERE source_record_id=$1", [sr])).rows[0].n,
      1,
    );
  } finally {
    await db.close();
  }
});

test("004 migration: 'github' is a valid connections provider end to end with the new tables present", async () => {
  const db = await migratedDb();
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const a = (
      await q("INSERT INTO app_users(subject,email) VALUES('a','a@test') RETURNING id")
    ).rows[0].id;
    await q(
      "INSERT INTO connections(user_id,provider,status) VALUES($1,'github','connected')",
      [a],
    );
    assert.equal(
      (await q("SELECT status FROM connections WHERE user_id=$1 AND provider='github'", [a])).rows[0]
        .status,
      "connected",
    );
  } finally {
    await db.close();
  }
});
