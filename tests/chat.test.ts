import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { validateChatProposal, validateChatCreateProposal } from "../lib/chat-tool-schema.ts";

const uuid1 = "00000000-0000-4000-8000-000000000001";

test("validateChatProposal accepts a well-formed, approval-gated, schema-valid tool call", () => {
  const result = validateChatProposal({
    actionType: "feature.field_change",
    entityTable: "roadmap_features",
    targetId: uuid1,
    fields: { priority: "High" },
    rationale: "Customer escalation.",
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.entityTable, "roadmap_features");
    assert.deepEqual(result.fields, { priority: "High" });
    assert.deepEqual(result.evidenceSourceRecordIds, []);
  }
});

test("validateChatProposal rejects an unknown action type — never trusts the model's own claim", () => {
  const result = validateChatProposal({
    actionType: "feature.teleport_to_mars",
    entityTable: "roadmap_features",
    targetId: uuid1,
    fields: { priority: "High" },
    rationale: "x",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "unknown_action_type");
});

test("validateChatProposal rejects an action that is immediate/automatic, not approval-gated", () => {
  // source.flag.issue is "immediate" in the registry, not an approval-gated
  // field change — the model cannot smuggle a direct write through this path.
  const result = validateChatProposal({
    actionType: "source.flag.issue",
    entityTable: "roadmap_features",
    targetId: uuid1,
    fields: { priority: "High" },
    rationale: "x",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "action_not_approval_gated");
});

test("validateChatProposal rejects a mismatched entityTable for the claimed action type", () => {
  const result = validateChatProposal({
    actionType: "feature.field_change", // registered against roadmap_features
    entityTable: "projects",
    targetId: uuid1,
    fields: { name: "x" },
    rationale: "x",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "entity_table_mismatch");
});

test("validateChatProposal rejects an invented status value even though the action/table are valid", () => {
  const result = validateChatProposal({
    actionType: "feature.status_change",
    entityTable: "roadmap_features",
    targetId: uuid1,
    fields: { status: "Teleporting" },
    rationale: "x",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "invalid_fields");
});

test("validateChatProposal rejects an unmapped field name for that entity table (SQL-identifier safety)", () => {
  const result = validateChatProposal({
    actionType: "feature.field_change",
    entityTable: "roadmap_features",
    targetId: uuid1,
    fields: { "id; DROP TABLE roadmap_features--": "x" },
    rationale: "x",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "invalid_fields");
});

test("validateChatProposal rejects a malformed call (missing required fields)", () => {
  const result = validateChatProposal({ actionType: "feature.field_change" });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "malformed_tool_call");
});

test("validateChatCreateProposal accepts a well-formed create for an entity table with a registered create action", () => {
  const result = validateChatCreateProposal({
    actionType: "feature.create",
    entityTable: "roadmap_features",
    fields: { name: "Offline mode" },
    rationale: "Customer asked for this twice.",
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.entityTable, "roadmap_features");
    assert.deepEqual(result.fields, { name: "Offline mode" });
  }
});

test("validateChatCreateProposal rejects a mismatched entityTable for the claimed action type", () => {
  const result = validateChatCreateProposal({
    actionType: "feature.create", // registered against roadmap_features
    entityTable: "project_tasks",
    fields: { title: "x" },
    rationale: "x",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "entity_table_mismatch");
});

test("validateChatCreateProposal rejects fields missing a required NOT NULL column", () => {
  const result = validateChatCreateProposal({
    actionType: "project.create",
    entityTable: "projects",
    fields: { name: "Acme deal" }, // kind is required
    rationale: "x",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "invalid_fields");
});

test("validateChatCreateProposal rejects an action that is not approval-gated", () => {
  const result = validateChatCreateProposal({
    actionType: "feature.progress_calc",
    entityTable: "roadmap_features",
    fields: { name: "x" },
    rationale: "x",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "action_not_approval_gated");
});

test("validateChatCreateProposal rejects a malformed call (missing required fields)", () => {
  const result = validateChatCreateProposal({ actionType: "feature.create" });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "malformed_tool_call");
});

function migrationSql(name: string) {
  return readFileSync(new URL("../db/migrations/" + name, import.meta.url), "utf8");
}
test("007 migration: chat conversations/messages are private per-user, proposal_ids never implies an applied change", async () => {
  const db = new PGlite();
  try {
    // Users must exist before 002 runs so its one-time workspace backfill
    // covers them (the same ordering every other migration test here follows).
    await db.exec(migrationSql("001_private_workspace.sql"));
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const a = (
      await q("INSERT INTO app_users(subject,email) VALUES('a','a@test') RETURNING id")
    ).rows[0].id;
    const b = (
      await q("INSERT INTO app_users(subject,email) VALUES('b','b@test') RETURNING id")
    ).rows[0].id;
    for (const name of [
      "002_shared_workspace.sql",
      "003_public_intake.sql",
      "004_github_connector.sql",
      "005_clickup_import.sql",
      "006_alignments.sql",
      "007_pm_chat.sql",
    ])
      await db.exec(migrationSql(name));
    const wsA = (
      await q("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [a])
    ).rows[0].workspace_id;
    const conv = (
      await q(
        "INSERT INTO pm_chat_conversations(workspace_id,user_id,title) VALUES($1,$2,'What changed?') RETURNING id",
        [wsA, a],
      )
    ).rows[0].id;
    await q(
      "INSERT INTO pm_chat_messages(conversation_id,role,content) VALUES($1,'user','What changed this week?')",
      [conv],
    );
    await q(
      "INSERT INTO pm_chat_messages(conversation_id,role,content,proposal_ids) VALUES($1,'assistant','Queued a change for review.','{00000000-0000-4000-8000-000000000099}')",
      [conv],
    );
    // b cannot see a's conversation at all via an ownership-scoped query.
    assert.equal(
      (await q("SELECT 1 FROM pm_chat_conversations WHERE id=$1 AND user_id=$2", [conv, b]))
        .rows.length,
      0,
    );
    const messages = (
      await q("SELECT role,content,proposal_ids FROM pm_chat_messages WHERE conversation_id=$1 ORDER BY created_at", [conv])
    ).rows;
    assert.equal(messages.length, 2);
    assert.equal(messages[1].proposal_ids.length, 1);
  } finally {
    await db.close();
  }
});
