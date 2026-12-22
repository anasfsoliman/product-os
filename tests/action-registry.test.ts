import test from "node:test";
import assert from "node:assert/strict";
import { ACTION_REGISTRY, actionMode } from "../lib/action-registry.ts";
import { ProposedChange, ProposalCreateInput, BacklogRequestFields } from "../lib/proposal-types.ts";

test("every registry entry has a valid mode and, when gated, is driven by actionMode", () => {
  const modes = new Set(["immediate", "approval", "automatic", "excluded"]);
  for (const [actionType, entry] of Object.entries(ACTION_REGISTRY)) {
    assert.ok(modes.has(entry.mode), actionType);
    assert.equal(actionMode(actionType as any), entry.mode);
  }
});

test("automatic exceptions are the ones the PRD calls out, not invented elsewhere", () => {
  assert.equal(ACTION_REGISTRY["request.estimate_confirmed_transition"].mode, "automatic");
  assert.equal(ACTION_REGISTRY["feature.estimate_confirmed_transition"].mode, "automatic");
  assert.equal(ACTION_REGISTRY["request.assign_pm"].mode, "automatic");
  assert.equal(ACTION_REGISTRY["request.category_assign"].mode, "automatic");
  assert.equal(ACTION_REGISTRY["duplicate.detect"].mode, "immediate");
});

test("excluded phase-1 actions stay excluded", () => {
  for (const key of [
    "intake.structure_nl",
    "intake.ask_missing_info",
    "request.accept_reject_defer",
    "request.notify_progress",
    "alignment.in_app_reminders",
    "alignment.external_summaries",
    "calendar.write",
    "email.internal",
    "email.external",
  ])
    assert.equal(ACTION_REGISTRY[key as keyof typeof ACTION_REGISTRY].mode, "excluded");
});

test("ProposedChange validates per-entity field shapes and rejects unknown/invalid fields", () => {
  const valid = ProposedChange.parse({
    entityTable: "backlog_requests",
    fields: { status: "Pending estimation", estimateConfirmed: true },
  });
  assert.equal(valid.fields.status, "Pending estimation");
  assert.throws(() =>
    ProposedChange.parse({
      entityTable: "backlog_requests",
      fields: { status: "Not a real status" },
    }),
  );
  assert.throws(() =>
    ProposedChange.parse({
      entityTable: "backlog_requests",
      fields: { notAField: true },
    }),
  );
  assert.throws(() =>
    ProposedChange.parse({ entityTable: "not_a_table", fields: {} }),
  );
});

test("BacklogRequestFields rejects an invented category", () => {
  assert.throws(() => BacklogRequestFields.parse({ category: "Invented" }));
  assert.equal(BacklogRequestFields.parse({ category: "POS" }).category, "POS");
});

test("ProposalCreateInput requires an idempotency key and defaults evidence/dependsOn", () => {
  const input = ProposalCreateInput.parse({
    workspaceId: "00000000-0000-4000-8000-000000000099",
    actionType: "feature.field_change",
    targetId: "00000000-0000-4000-8000-000000000001",
    targetVersion: 3,
    change: { entityTable: "roadmap_features", fields: { priority: "High" } },
    idempotencyKey: "k1",
  });
  assert.deepEqual(input.evidence, []);
  assert.deepEqual(input.dependsOn, []);
  assert.throws(() =>
    ProposalCreateInput.parse({
      workspaceId: "00000000-0000-4000-8000-000000000099",
      actionType: "feature.field_change",
      targetId: null,
      targetVersion: null,
      change: { entityTable: "roadmap_features", fields: {} },
    }),
  );
});
