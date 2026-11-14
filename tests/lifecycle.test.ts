import test from "node:test";
import assert from "node:assert/strict";
import { newFeature, type Feature } from "../lib/domain.ts";
import {
  LIFECYCLE_TEMPLATE,
  changeStep,
  moveStep,
  ensureLifecycle,
  lifecycleProgress,
} from "../lib/lifecycle.ts";
import {
  nextMilestone,
  overrideMilestone,
  assessDelivery,
  emptyDelivery,
  migrateFeature,
} from "../lib/delivery.ts";
const at = "2026-11-04T10:00:00.000Z";
const steps = (f: Feature) => f.delivery!.milestones;
test("new features receive independent stable ordered instances of the 14 defaults", () => {
  const a = newFeature("A", ""),
    b = newFeature("B", "");
  assert.equal(steps(a).length, 14);
  assert.deepEqual(
    steps(a).map((s) => s.name),
    LIFECYCLE_TEMPLATE.map((t) => t.name),
  );
  assert.equal(new Set(steps(a).map((s) => s.id)).size, 14);
  assert.ok(steps(a).every((s) => !s.due && s.status === "Pending"));
  assert.notEqual(steps(a)[0].id, steps(b)[0].id);
  const changed = changeStep(a, steps(a)[0].id, { name: "Local kickoff" }, at);
  assert.equal(steps(b)[0].name, LIFECYCLE_TEMPLATE[0].name);
  assert.equal(steps(changed)[0].name, "Local kickoff");
});
test("completion is non-chronological, dated and audited; reopening retains history", () => {
  let f = newFeature("A", "");
  const qa = steps(f)[10].id,
    first = steps(f)[0].id;
  f = changeStep(f, qa, { status: "Complete" }, at);
  assert.equal(nextMilestone(f).milestone?.id, first);
  assert.deepEqual(lifecycleProgress(f), { completed: 1, total: 14 });
  assert.equal(steps(f)[10].completedAt, at);
  f = changeStep(f, qa, { status: "Pending" }, "2026-11-05T10:00:00Z");
  assert.equal(steps(f)[10].completedAt, null);
  assert.equal(f.delivery!.lifecycleHistory![0].action, "Completed");
  assert.equal(f.delivery!.lifecycleHistory![1].action, "Reopened");
});
test("exclusion and restoration preserve completion and dates, while progress ignores excluded steps", () => {
  let f = newFeature("A", "");
  const id = steps(f)[0].id;
  f = changeStep(f, id, { status: "Complete" }, at);
  f = changeStep(f, id, { excluded: true }, at);
  assert.deepEqual(lifecycleProgress(f), { completed: 0, total: 13 });
  assert.equal(steps(f)[0].completedAt, at);
  assert.throws(() => changeStep(f, id, { status: "Pending" }), /Restore/);
  f = changeStep(f, id, { excluded: false }, at);
  assert.deepEqual(lifecycleProgress(f), { completed: 1, total: 14 });
  assert.equal(steps(f)[0].status, "Complete");
});
test("next step follows configured sequence, never skips blockers or prioritizes later dates", () => {
  let f = newFeature("A", "");
  const first = steps(f)[0].id,
    later = steps(f)[3].id;
  f = changeStep(f, later, { due: "2020-01-01", criticalPath: true }, at);
  f.delivery!.dependencies = [
    {
      id: "dep",
      title: "Blocker",
      milestoneId: first,
      status: "Open",
      critical: true,
      preventsProgress: true,
      verified: true,
      evidence: [{ ref: "review", detail: "Confirmed" }],
    },
  ];
  assert.equal(nextMilestone(f).milestone?.id, first);
  f = moveStep(f, later, -1, at);
  f = moveStep(f, later, -1, at);
  f = moveStep(f, later, -1, at);
  assert.equal(nextMilestone(f).milestone?.id, later);
  f = changeStep(f, later, { excluded: true }, at);
  assert.equal(nextMilestone(f).milestone?.id, first);
  f = changeStep(f, later, { excluded: false }, at);
  assert.equal(nextMilestone(f).milestone?.id, later);
});
test("override persists until reset, exclusion suspends it without selecting an excluded step", () => {
  let f = newFeature("A", "");
  const first = steps(f)[0].id,
    chosen = steps(f)[5].id;
  f = overrideMilestone(f, chosen);
  f = changeStep(f, chosen, { status: "Complete" }, at);
  assert.equal(nextMilestone(f).milestone?.id, chosen);
  f = changeStep(f, chosen, { excluded: true }, at);
  assert.equal(f.delivery!.nextOverrideId, chosen);
  assert.equal(nextMilestone(f).milestone?.id, first);
  assert.equal(nextMilestone(f).manual, true);
  assert.throws(() => overrideMilestone(f, chosen));
  f = changeStep(f, chosen, { excluded: false }, at);
  assert.equal(nextMilestone(f).milestone?.id, chosen);
  f = overrideMilestone(f, null);
  assert.equal(nextMilestone(f).milestone?.id, first);
  assert.equal(nextMilestone(f).manual, false);
});
test("all completed or excluded steps yield All steps complete", () => {
  let f = newFeature("A", "");
  for (const m of steps(f)) f = changeStep(f, m.id, { status: "Complete" }, at);
  assert.equal(nextMilestone(f).milestone, null);
  assert.equal(nextMilestone(f).reason, "All steps complete");
  assert.deepEqual(lifecycleProgress(f), { completed: 14, total: 14 });
  f = changeStep(f, steps(f)[2].id, { status: "Pending" }, at);
  assert.equal(nextMilestone(f).milestone?.id, steps(f)[2].id);
});
test("risk ignores excluded/completed dates, blockers and capacity, restoring re-evaluates them", () => {
  let f = newFeature("A", "");
  f.updatedAt = at;
  f.delivery!.assessed = true;
  f.delivery!.evidence = [{ ref: "review", detail: "Confirmed baseline" }];
  const id = steps(f)[0].id;
  f = changeStep(f, id, { due: "2026-11-01", criticalPath: true }, at);
  f.delivery!.signals = [
    {
      id: "block",
      kind: "blocker",
      title: "Confirmed",
      impact: "blocker",
      critical: true,
      verification: "Verified",
      resolved: false,
      milestoneId: id,
      evidence: [{ ref: "review", detail: "Blocked" }],
      action: "Resolve",
    },
  ];
  f.delivery!.capacity = {
    milestoneId: id,
    remainingCriticalHours: 100,
    availableHours: 1,
    verified: true,
    evidence: [{ ref: "review", detail: "Known estimate" }],
  };
  assert.equal(
    assessDelivery(f, undefined, "2026-11-04").feature.status,
    "Blocked",
  );
  f = changeStep(f, id, { excluded: true }, at);
  assert.equal(
    assessDelivery(f, undefined, "2026-11-04").feature.findings.some(
      (x) => x.milestoneId === id,
    ),
    false,
  );
  f = changeStep(f, id, { excluded: false }, at);
  assert.equal(
    assessDelivery(f, undefined, "2026-11-04").feature.status,
    "Blocked",
  );
  f = changeStep(f, id, { status: "Complete" }, at);
  assert.equal(
    assessDelivery(f, undefined, "2026-11-04").feature.findings.some(
      (x) => x.milestoneId === id,
    ),
    false,
  );
});
test("non-chronological completion alone creates no risk and blank dates stay blank", () => {
  let f = newFeature("A", "");
  f.updatedAt = at;
  f.delivery!.assessed = true;
  f.delivery!.evidence = [{ ref: "review", detail: "Reviewed" }];
  f = changeStep(f, steps(f)[13].id, { status: "Complete" }, at);
  assert.equal(
    assessDelivery(f, undefined, "2026-11-04").feature.status,
    "On Track",
  );
  assert.ok(steps(f).every((m) => m.due === ""));
});
test("migration is idempotent and preserves legacy completion, IDs, dates, overrides and artifacts", () => {
  let f = newFeature("Old", "");
  const old = {
    ...steps(f)[0],
    id: "old-id",
    name: "Custom completed work",
    status: "Complete" as const,
    due: "2026-10-01",
    completedAt: at,
  };
  f = {
    ...f,
    delivery: {
      ...emptyDelivery(),
      milestones: [old],
      nextOverrideId: "old-id",
    },
  };
  const migrated = ensureLifecycle(migrateFeature(f));
  assert.equal(steps(migrated).length, 15);
  assert.equal(steps(migrated).find((m) => m.id === "old-id")?.completedAt, at);
  assert.equal(migrated.delivery!.nextOverrideId, "old-id");
  assert.deepEqual(ensureLifecycle(migrated), migrated);
  assert.deepEqual(JSON.parse(JSON.stringify(migrated)), migrated);
  assert.equal(steps(f).length, 1);
});
test("artifact links attach per step without auto-completing work and can be removed", () => {
  let f = newFeature("A", "");
  const id = steps(f)[1].id;
  f = changeStep(
    f,
    id,
    {
      links: [
        { kind: "Story", id: "S1" },
        { kind: "PRD", id: "prd-v1" },
        { kind: "Action", id: "a" },
      ],
    },
    at,
  );
  assert.deepEqual(steps(f)[1].storyIds, ["S1"]);
  assert.equal(steps(f)[1].status, "Pending");
  f = changeStep(f, id, { links: [] }, at);
  assert.deepEqual(steps(f)[1].storyIds, []);
  assert.ok(f.delivery!.lifecycleHistory!.length === 2);
});
