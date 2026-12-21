import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { EDIT_ACTIONS } from "../lib/edit-actions.ts";
import { ACTION_REGISTRY } from "../lib/action-registry.ts";
import {
  BacklogRequestFields,
  RoadmapFeatureFields,
  ProjectFields,
  ProjectTaskFields,
} from "../lib/proposal-types.ts";

const FIELDS_SCHEMA_BY_TABLE = {
  backlog_requests: BacklogRequestFields,
  roadmap_features: RoadmapFeatureFields,
  projects: ProjectFields,
  project_tasks: ProjectTaskFields,
} as const;

// Guards against the config in lib/edit-actions.ts drifting from the real
// per-table field-change schemas in lib/proposal-types.ts (e.g. a typo'd key,
// or a field renamed in one place and not the other) — every field this UI
// config offers must be a real, optional, approval-eligible field on that
// table's *Fields schema.
test("every EDIT_ACTIONS field key is a real key on that table's *Fields schema", () => {
  for (const [table, actions] of Object.entries(EDIT_ACTIONS)) {
    const schema = FIELDS_SCHEMA_BY_TABLE[table as keyof typeof FIELDS_SCHEMA_BY_TABLE];
    const validKeys = new Set(Object.keys(schema.shape));
    for (const action of actions) {
      for (const field of action.fields) {
        assert.ok(
          validKeys.has(field.key),
          `${table}/${action.actionType}: "${field.key}" is not a key of its *Fields schema`,
        );
      }
    }
  }
});

// Every action type this UI offers must actually be registered as an
// approval-gated action against the exact entity table it's listed under —
// otherwise the proposal it submits would be rejected by
// server/approval-engine.ts's createProposal at the entityTable-match check.
test("every EDIT_ACTIONS actionType is approval-gated against the right entity table", () => {
  for (const [table, actions] of Object.entries(EDIT_ACTIONS)) {
    for (const action of actions) {
      const entry = (ACTION_REGISTRY as Record<string, { mode: string; entityTable?: string }>)[
        action.actionType
      ];
      assert.ok(entry, `${action.actionType} is not a registered action type`);
      assert.equal(entry.mode, "approval");
      assert.equal(entry.entityTable, table);
    }
  }
});

test("no entity table is left with zero edit actions", () => {
  for (const actions of Object.values(EDIT_ACTIONS)) assert.ok(actions.length > 0);
});

// server/approval-engine.ts's getWorkspaceRecord is "server-only" and can't be
// imported into a test (matches this repo's established convention). This
// replicates its exact SELECT for each table by hand against a real schema.
function migrationSql(name: string) {
  return readFileSync(new URL("../db/migrations/" + name, import.meta.url), "utf8");
}
async function migratedDbWithUser() {
  const db = new PGlite();
  await db.exec(migrationSql("001_private_workspace.sql"));
  const userId = (
    await db.query<any>("INSERT INTO app_users(subject,email) VALUES('a','a@test') RETURNING id")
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
  ])
    await db.exec(migrationSql(name));
  const workspaceId = (
    await db.query<any>("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [userId])
  ).rows[0].workspace_id;
  return { db, userId, workspaceId };
}

test("getWorkspaceRecord's roadmap_features query returns the exact fields EDIT_ACTIONS edits, camelCased", async () => {
  const { db, workspaceId } = await migratedDbWithUser();
  try {
    const feature = (
      await db.query<any>(
        "INSERT INTO roadmap_features(workspace_id,name,status,priority,target_date) VALUES($1,'Offline mode','Planned','P1','2026-06-01') RETURNING id",
        [workspaceId],
      )
    ).rows[0];
    const row = (
      await db.query<any>(
        `SELECT id, name, status, priority, owner_user_id AS "ownerUserId",
                target_date AS "targetDate", version
         FROM roadmap_features WHERE id=$1 AND workspace_id=$2
         AND archived_at IS NULL AND deleted_at IS NULL AND merged_into_id IS NULL`,
        [feature.id, workspaceId],
      )
    ).rows[0];
    assert.equal(row.status, "Planned");
    assert.equal(row.priority, "P1");
    assert.equal(row.ownerUserId, null);
    assert.equal(row.version, 1);

    await db.query("UPDATE roadmap_features SET archived_at=now() WHERE id=$1", [feature.id]);
    const afterArchive = (
      await db.query<any>(
        `SELECT id FROM roadmap_features WHERE id=$1 AND workspace_id=$2
         AND archived_at IS NULL AND deleted_at IS NULL AND merged_into_id IS NULL`,
        [feature.id, workspaceId],
      )
    ).rows;
    assert.equal(afterArchive.length, 0);
  } finally {
    await db.close();
  }
});

test("getWorkspaceRecord's project_tasks query scopes through the parent project's workspace_id", async () => {
  const { db, userId, workspaceId } = await migratedDbWithUser();
  try {
    const project = (
      await db.query<any>(
        "INSERT INTO projects(workspace_id,name,kind) VALUES($1,'Acme deal','account_opportunity') RETURNING id",
        [workspaceId],
      )
    ).rows[0];
    const task = (
      await db.query<any>(
        "INSERT INTO project_tasks(project_id,title,status) VALUES($1,'Kick off','To do') RETURNING id",
        [project.id],
      )
    ).rows[0];
    const otherWorkspace = (
      await db.query<any>(
        "INSERT INTO workspaces(id,name,owner_user_id) VALUES(gen_random_uuid(),'Other',$1) RETURNING id",
        [userId],
      )
    ).rows[0].id;
    const row = (
      await db.query<any>(
        `SELECT t.id, t.title, t.description, t.owner_user_id AS "ownerUserId",
                t.due_date AS "dueDate", t.status, t.version
         FROM project_tasks t JOIN projects p ON p.id=t.project_id
         WHERE t.id=$1 AND p.workspace_id=$2 AND t.archived_at IS NULL AND t.deleted_at IS NULL`,
        [task.id, workspaceId],
      )
    ).rows;
    assert.equal(row.length, 1);
    assert.equal(row[0].title, "Kick off");

    const wrongWorkspace = (
      await db.query<any>(
        `SELECT t.id FROM project_tasks t JOIN projects p ON p.id=t.project_id
         WHERE t.id=$1 AND p.workspace_id=$2 AND t.archived_at IS NULL AND t.deleted_at IS NULL`,
        [task.id, otherWorkspace],
      )
    ).rows;
    assert.equal(wrongWorkspace.length, 0);
  } finally {
    await db.close();
  }
});
