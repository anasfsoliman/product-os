import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { insertEntity } from "../server/concurrency.ts";
import {
  ProposedCreate,
  RoadmapFeatureCreateFields,
  ProjectCreateFields,
  ProjectTaskCreateFields,
  ProposalCreateInput,
  camelToSnake,
} from "../lib/proposal-types.ts";

// Create-shaped field schemas: lib/proposal-types.ts's *Fields schemas (used for
// field-change diffs) are all-optional, so they can't stand in for "what a brand
// new row needs" — these are the separate schemas that do require a table's real
// NOT NULL columns.
test("create-shaped field schemas require what a brand new row actually needs", () => {
  assert.throws(() => RoadmapFeatureCreateFields.parse({}));
  assert.equal(RoadmapFeatureCreateFields.parse({ name: "Offline mode" }).name, "Offline mode");

  assert.throws(() => ProjectCreateFields.parse({ name: "Acme" })); // kind is required
  assert.equal(
    ProjectCreateFields.parse({ name: "Acme", kind: "partnership" }).kind,
    "partnership",
  );
  assert.throws(() => ProjectCreateFields.parse({ name: "Acme", kind: "not_a_kind" }));

  assert.throws(() => ProjectTaskCreateFields.parse({ title: "Do the thing" })); // projectId required
  const task = ProjectTaskCreateFields.parse({
    projectId: "00000000-0000-4000-8000-000000000001",
    title: "Do the thing",
  });
  assert.equal(task.title, "Do the thing");

  // Still strict: an extra/unknown key is rejected, same as the field-change schemas.
  assert.throws(() =>
    RoadmapFeatureCreateFields.parse({ name: "X", notAField: true }),
  );
});

test("ProposedCreate discriminates by entityTable the same way ProposedChange does", () => {
  assert.throws(() =>
    ProposedCreate.parse({ entityTable: "backlog_requests", fields: {} }),
  ); // backlog_requests has no approval-gated create action
  const parsed = ProposedCreate.parse({
    entityTable: "projects",
    fields: { name: "Acme deal", kind: "account_opportunity" },
  });
  assert.equal(parsed.entityTable, "projects");
});

test("ProposalCreateInput accepts a null-targetId create payload alongside the existing field-change shape", () => {
  const input = ProposalCreateInput.parse({
    workspaceId: "00000000-0000-4000-8000-000000000099",
    actionType: "feature.create",
    targetId: null,
    targetVersion: null,
    change: { entityTable: "roadmap_features", fields: { name: "New feature" } },
    idempotencyKey: "create-1",
  });
  assert.equal(input.targetId, null);
});

test("insertEntity creates a row in each entity table and returns its id/version, scoped the way the DB actually requires", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      readFileSync(new URL("../db/migrations/001_private_workspace.sql", import.meta.url), "utf8"),
    );
    const userId = (
      await db.query<any>("INSERT INTO app_users(subject,email) VALUES('a','a@test') RETURNING id")
    ).rows[0].id;
    await db.exec(
      readFileSync(new URL("../db/migrations/002_shared_workspace.sql", import.meta.url), "utf8"),
    );
    const workspaceId = (
      await db.query<any>("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [userId])
    ).rows[0].workspace_id;
    const query = (sql: string, values: any[]) => db.query<any>(sql, values);

    // roadmap_features and projects are scoped by workspace_id directly.
    const feature = await insertEntity(query, "roadmap_features", {
      workspace_id: workspaceId,
      name: "Offline mode",
    });
    assert.equal(feature.version, 1);
    assert.ok(feature.id);

    const project = await insertEntity(query, "projects", {
      workspace_id: workspaceId,
      name: "Acme deal",
      kind: "account_opportunity",
    });
    assert.equal(project.version, 1);

    // project_tasks has no workspace_id column at all — scoped via project_id.
    const task = await insertEntity(query, "project_tasks", {
      project_id: project.id,
      title: "Kick off",
    });
    assert.equal(task.version, 1);
    const taskRow = (
      await db.query<any>("SELECT project_id FROM project_tasks WHERE id=$1", [task.id])
    ).rows[0];
    assert.equal(taskRow.project_id, project.id);

    await assert.rejects(
      () => insertEntity(query, "app_users" as any, { subject: "x", email: "x@test" }),
      /invalid_entity_table/,
    );
    await assert.rejects(
      () => insertEntity(query, "roadmap_features", {}),
      /invalid_request/,
    );

    // camelToSnake maps a create payload's field names onto the real column
    // names one-for-one, exactly as server/approval-engine.ts's approveProposal
    // relies on when it turns a create proposal's proposed_value into the
    // insertEntity() `set` object.
    const camel = { name: "Renamed via proposal", priority: "High" };
    const snake = Object.fromEntries(
      Object.entries(camel).map(([k, v]) => [camelToSnake(k), v]),
    );
    assert.deepEqual(snake, { name: "Renamed via proposal", priority: "High" });
    assert.equal(camelToSnake("targetDate"), "target_date");
    assert.equal(camelToSnake("projectId"), "project_id");

    // A proposals row with target_id NULL (the shape a record-creation proposal
    // is stored as) is accepted by the schema — target_id has no NOT NULL.
    await db.query(
      `INSERT INTO proposals(workspace_id, action_type, target_table, target_id, target_version, proposed_value, idempotency_key, created_by)
       VALUES($1,'feature.create','roadmap_features',NULL,NULL,'{"name":"Another feature"}','create-idemp',$2)`,
      [workspaceId, userId],
    );
    const stored = (
      await db.query<any>("SELECT target_id FROM proposals WHERE idempotency_key='create-idemp'")
    ).rows[0];
    assert.equal(stored.target_id, null);
  } finally {
    await db.close();
  }
});
