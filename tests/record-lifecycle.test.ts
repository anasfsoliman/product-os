import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { ProposedLifecycle, ProposalCreateInput } from "../lib/proposal-types.ts";
import { updateVersioned } from "../server/concurrency.ts";

test("ProposedLifecycle: archive/delete apply to all four tables, merge excludes project_tasks and requires sourceId", () => {
  for (const action of ["archive", "delete"] as const) {
    for (const entityTable of [
      "backlog_requests",
      "roadmap_features",
      "projects",
      "project_tasks",
    ] as const) {
      assert.equal(ProposedLifecycle.parse({ action, entityTable }).entityTable, entityTable);
    }
  }
  assert.throws(() =>
    ProposedLifecycle.parse({ action: "merge", entityTable: "project_tasks", sourceId: crypto.randomUUID() }),
  );
  assert.throws(() => ProposedLifecycle.parse({ action: "merge", entityTable: "projects" })); // sourceId required
  const merge = ProposedLifecycle.parse({
    action: "merge",
    entityTable: "projects",
    sourceId: "00000000-0000-4000-8000-000000000001",
  });
  assert.equal(merge.action, "merge");
  // Strict: archive/delete reject a stray sourceId, the same way a field-change
  // schema rejects an unknown field.
  assert.throws(() =>
    ProposedLifecycle.parse({
      action: "archive",
      entityTable: "projects",
      sourceId: "00000000-0000-4000-8000-000000000001",
    }),
  );
});

test("ProposalCreateInput accepts a lifecycle change payload alongside field-change/create", () => {
  const input = ProposalCreateInput.parse({
    workspaceId: "00000000-0000-4000-8000-000000000099",
    actionType: "record.archive",
    targetId: "00000000-0000-4000-8000-000000000001",
    targetVersion: 1,
    change: { action: "archive", entityTable: "roadmap_features" },
    idempotencyKey: "archive-1",
  });
  assert.equal(input.targetId, "00000000-0000-4000-8000-000000000001");
});

async function migrate001(db: PGlite) {
  await db.exec(
    readFileSync(new URL("../db/migrations/001_private_workspace.sql", import.meta.url), "utf8"),
  );
}

// 001 must run before any app_users row is inserted (its own table), and every
// migration after it must run in order once that user exists, matching the
// pattern every other schema-level test in this repo follows.
async function migrateRest(db: PGlite) {
  for (const file of [
    "002_shared_workspace.sql",
    "003_public_intake.sql",
    "004_github_connector.sql",
    "005_clickup_import.sql",
    "006_alignments.sql",
    "007_pm_chat.sql",
    "008_workspace_invites.sql",
    "009_record_lifecycle.sql",
  ]) {
    await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), "utf8"));
  }
}

test("archive/delete hide a row from an 'active records' query but never touch the row or its links", async () => {
  const db = new PGlite();
  try {
    await migrate001(db);
    const userId = (
      await db.query<any>("INSERT INTO app_users(subject,email) VALUES('a','a@test') RETURNING id")
    ).rows[0].id;
    await migrateRest(db);
    const workspaceId = (
      await db.query<any>("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [userId])
    ).rows[0].workspace_id;
    const q = (sql: string, values: any[]) => db.query<any>(sql, values);

    const feature = (
      await db.query<any>(
        "INSERT INTO roadmap_features(workspace_id,name) VALUES($1,'Offline mode') RETURNING id,version",
        [workspaceId],
      )
    ).rows[0];

    const activeFeatures = async () =>
      (
        await db.query<any>(
          "SELECT id FROM roadmap_features WHERE workspace_id=$1 AND archived_at IS NULL AND deleted_at IS NULL AND merged_into_id IS NULL",
          [workspaceId],
        )
      ).rows;

    assert.equal((await activeFeatures()).length, 1);

    await updateVersioned(q, "roadmap_features", feature.id, feature.version, {
      archived_at: new Date().toISOString(),
    });
    assert.equal((await activeFeatures()).length, 0);
    const stillThere = (
      await db.query<any>("SELECT name, archived_at, deleted_at FROM roadmap_features WHERE id=$1", [
        feature.id,
      ])
    ).rows[0];
    assert.equal(stillThere.name, "Offline mode"); // archiving never loses data
    assert.ok(stillThere.archived_at);
    assert.equal(stillThere.deleted_at, null);

    // "Delete" is the second, independent soft marker — same hiding effect, no
    // real DELETE, so this is just confirming the column is distinct from archive.
    const feature2 = (
      await db.query<any>(
        "INSERT INTO roadmap_features(workspace_id,name) VALUES($1,'Another feature') RETURNING id,version",
        [workspaceId],
      )
    ).rows[0];
    await updateVersioned(q, "roadmap_features", feature2.id, feature2.version, {
      deleted_at: new Date().toISOString(),
    });
    assert.equal((await activeFeatures()).length, 0);
    const deletedRow = (
      await db.query<any>("SELECT count(*)::int AS n FROM roadmap_features WHERE id=$1", [feature2.id])
    ).rows[0];
    assert.equal(deletedRow.n, 1); // the row is never actually removed
  } finally {
    await db.close();
  }
});

// Mirrors server/approval-engine.ts's executeMerge step by step (that function is
// in a "server-only" file and can't be imported directly into a test — same
// convention as every other db()-coupled server/*.ts file in this repo).
test("merging two projects repoints every link table and moves project_tasks to the survivor", async () => {
  const db = new PGlite();
  try {
    await migrate001(db);
    const userId = (
      await db.query<any>("INSERT INTO app_users(subject,email) VALUES('a','a@test') RETURNING id")
    ).rows[0].id;
    await migrateRest(db);
    const workspaceId = (
      await db.query<any>("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [userId])
    ).rows[0].workspace_id;

    const target = (
      await db.query<any>(
        "INSERT INTO projects(workspace_id,name,kind) VALUES($1,'Acme (survivor)','account_opportunity') RETURNING id,version",
        [workspaceId],
      )
    ).rows[0];
    const source = (
      await db.query<any>(
        "INSERT INTO projects(workspace_id,name,kind) VALUES($1,'Acme (duplicate)','account_opportunity') RETURNING id,version",
        [workspaceId],
      )
    ).rows[0];
    const task = (
      await db.query<any>("INSERT INTO project_tasks(project_id,title) VALUES($1,'Kick off') RETURNING id", [
        source.id,
      ])
    ).rows[0];
    const feature = (
      await db.query<any>("INSERT INTO roadmap_features(workspace_id,name) VALUES($1,'F') RETURNING id", [
        workspaceId,
      ])
    ).rows[0];
    const request = (
      await db.query<any>(
        "INSERT INTO backlog_requests(workspace_id,title,requester_name,requesting_team,category) VALUES($1,'R','Alice','Ops','POS') RETURNING id",
        [workspaceId],
      )
    ).rows[0];
    await db.query("INSERT INTO project_feature_links(project_id,feature_id) VALUES($1,$2)", [
      source.id,
      feature.id,
    ]);
    await db.query("INSERT INTO project_request_links(project_id,request_id) VALUES($1,$2)", [
      source.id,
      request.id,
    ]);
    const storyRecord = (
      await db.query<any>(
        "INSERT INTO source_records(owner_user_id,provider,external_id,title) VALUES($1,'github','gh-1','A story') RETURNING id",
        [userId],
      )
    ).rows[0];
    await db.query(
      "INSERT INTO github_story_links(source_record_id,linked_type,linked_id) VALUES($1,'project',$2)",
      [storyRecord.id, source.id],
    );

    // --- replicate executeMerge's project branch ---
    await db.query(
      "INSERT INTO project_request_links(project_id, request_id) SELECT $1, request_id FROM project_request_links WHERE project_id=$2 ON CONFLICT DO NOTHING",
      [target.id, source.id],
    );
    await db.query("DELETE FROM project_request_links WHERE project_id=$1", [source.id]);
    await db.query(
      "INSERT INTO project_feature_links(project_id, feature_id) SELECT $1, feature_id FROM project_feature_links WHERE project_id=$2 ON CONFLICT DO NOTHING",
      [target.id, source.id],
    );
    await db.query("DELETE FROM project_feature_links WHERE project_id=$1", [source.id]);
    await db.query("UPDATE project_tasks SET project_id=$1 WHERE project_id=$2", [target.id, source.id]);
    await db.query(
      "INSERT INTO github_story_links(source_record_id, linked_type, linked_id) SELECT source_record_id, linked_type, $1 FROM github_story_links WHERE linked_type=$2 AND linked_id=$3 ON CONFLICT DO NOTHING",
      [target.id, "project", source.id],
    );
    await db.query("DELETE FROM github_story_links WHERE linked_type=$1 AND linked_id=$2", [
      "project",
      source.id,
    ]);
    await updateVersioned(
      (sql, values) => db.query<any>(sql, values),
      "projects",
      source.id,
      source.version,
      { merged_into_id: target.id, archived_at: new Date().toISOString() },
    );
    // --- end replication ---

    assert.equal(
      (await db.query<any>("SELECT project_id FROM project_tasks WHERE id=$1", [task.id])).rows[0]
        .project_id,
      target.id,
    );
    assert.deepEqual(
      (await db.query<any>("SELECT project_id FROM project_feature_links WHERE feature_id=$1", [feature.id]))
        .rows.map((r: any) => r.project_id),
      [target.id],
    );
    assert.deepEqual(
      (await db.query<any>("SELECT project_id FROM project_request_links WHERE request_id=$1", [request.id]))
        .rows.map((r: any) => r.project_id),
      [target.id],
    );
    assert.deepEqual(
      (
        await db.query<any>("SELECT linked_id FROM github_story_links WHERE source_record_id=$1", [
          storyRecord.id,
        ])
      ).rows.map((r: any) => r.linked_id),
      [target.id],
    );
    const mergedSource = (
      await db.query<any>("SELECT merged_into_id, archived_at, name FROM projects WHERE id=$1", [source.id])
    ).rows[0];
    assert.equal(mergedSource.merged_into_id, target.id);
    assert.ok(mergedSource.archived_at);
    assert.equal(mergedSource.name, "Acme (duplicate)"); // history retained, never overwritten
    // The survivor itself is untouched by the merge.
    const survivor = (await db.query<any>("SELECT name FROM projects WHERE id=$1", [target.id])).rows[0];
    assert.equal(survivor.name, "Acme (survivor)");
  } finally {
    await db.close();
  }
});
