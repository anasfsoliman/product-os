import test from "node:test";
import assert from "node:assert/strict";
import {
  newFeature,
  generateTodos,
  type Feature,
  type State,
  type Todo,
} from "../lib/domain.ts";
import {
  assessDelivery,
  emptyDelivery,
  workingDays,
  nextMilestone,
  overrideMilestone,
  normalizeState,
  moveTask,
  orderedTodos,
  validateConfig,
  DEFAULT_RISK_CONFIG,
  type Milestone,
  type RiskSignal,
} from "../lib/delivery.ts";
import { outstandingActions, portfolioVisible } from "../lib/actions.ts";
const date = "2026-11-02";
const evidence = [
  { ref: "mock-review", detail: "Reviewed synthetic test evidence" },
];
function feature(): Feature {
  return {
    ...newFeature("Fixture", "Mock only"),
    id: "F",
    stage: "Development",
    updatedAt: date,
    target: "",
    delivery: { ...emptyDelivery(), assessed: true, evidence },
  };
}
function milestone(id = "M", patch: Partial<Milestone> = {}): Milestone {
  return {
    id,
    name: id,
    status: "Pending",
    due: "2026-11-12",
    sequence: 1,
    stages: [],
    dependencyIds: [],
    storyIds: [],
    criticalPath: true,
    evidence,
    ...patch,
  };
}
function signal(patch: Partial<RiskSignal> = {}): RiskSignal {
  return {
    id: "S",
    kind: "blocker",
    title: "Confirmed blocker",
    impact: "blocker",
    critical: true,
    verification: "Verified",
    resolved: false,
    milestoneId: "M",
    evidence,
    action: "Resolve the blocker",
    ...patch,
  };
}
function state(f = feature()): State {
  return {
    schema: 1,
    features: [f],
    todos: [],
    documents: [],
    requests: [],
    activity: [],
    settings: { name: "Test", workspace: "Test" },
    lastRun: null,
  };
}
function assess(f: Feature) {
  return assessDelivery(f, DEFAULT_RISK_CONFIG, date);
}
function todo(id: string, priority: Todo["priority"] = "Medium"): Todo {
  return {
    id,
    title: id,
    description: "",
    action: "Review",
    featureId: "F",
    requester: "Mock",
    identified: date,
    due: "",
    priority,
    reason: "",
    sourceIds: [],
    status: "Suggested",
  };
}
test("workdays exclude Friday and Saturday; threshold includes ending working date", () => {
  assert.equal(workingDays("2026-10-29", "2026-11-01"), 1);
  assert.equal(workingDays("2026-11-02", "2026-11-09"), 5);
  assert.equal(workingDays("2026-11-09", "2026-11-02"), -5);
  assert.equal(workingDays("2026-10-30", "2026-10-31", [1, 2, 3, 4, 5]), 0);
  assert.throws(() =>
    validateConfig({ ...DEFAULT_RISK_CONFIG, deadlineDays: 0 }),
  );
});
test("reviewed baseline is On Track; missing reliable data is Needs Assessment", () => {
  assert.equal(assess(feature()).feature.status, "On Track");
  assert.equal(
    assess(newFeature("Unknown", "")).feature.status,
    "Needs Assessment",
  );
});
test("deadline proximity warns without escalation; overdue critical milestone is At Risk", () => {
  const f = feature();
  f.delivery!.milestones = [milestone("M", { due: "2026-11-09" })];
  assert.equal(assess(f).feature.status, "On Track");
  assert.equal(assess(f).feature.findings[0].level, "warning");
  f.delivery!.milestones[0].due = "2026-11-01";
  assert.equal(assess(f).feature.status, "At Risk");
  assert.equal(assess(f).milestones.M.status, "At Risk");
  assert.equal(outstandingActions(state(f), f, date).length, 1);
});
test("non-critical overdue milestone does not falsely threaten feature delivery", () => {
  const f = feature();
  f.delivery!.milestones = [
    milestone("M", { due: "2026-11-01", criticalPath: false }),
  ];
  assert.equal(assess(f).milestones.M.status, "At Risk");
  assert.equal(assess(f).feature.status, "On Track");
  assert.match(
    assess(f).feature.findings[0].trigger,
    /No confirmed critical-path/,
  );
});
test("verified critical dependency blocks; unverified or empty evidence cannot", () => {
  const f = feature();
  f.delivery!.dependencies = [
    {
      id: "D",
      title: "Dependency",
      status: "Open",
      critical: true,
      preventsProgress: true,
      verified: true,
      milestoneId: "M",
      evidence,
    },
  ];
  assert.equal(assess(f).feature.status, "Blocked");
  f.delivery!.dependencies[0].evidence = [];
  assert.equal(assess(f).feature.status, "On Track");
  f.delivery!.dependencies[0].evidence = evidence;
  f.delivery!.dependencies[0].status = "Resolved";
  assert.equal(assess(f).feature.status, "On Track");
});
test("critical decisions escalate based on impact; inferred signals need human review", () => {
  const f = feature();
  f.delivery!.signals = [signal({ kind: "decision", impact: "threat" })];
  assert.equal(assess(f).feature.status, "At Risk");
  f.delivery!.signals[0].impact = "blocker";
  assert.equal(assess(f).feature.status, "Blocked");
  f.delivery!.signals[0].verification = "Needs review";
  assert.equal(assess(f).feature.status, "On Track");
  assert.equal(outstandingActions(state(f), f, date).length, 0);
  f.delivery!.signals[0].verification = "Verified";
  f.delivery!.signals[0].evidence = [];
  assert.equal(assess(f).feature.status, "On Track");
});
test("On Hold is an explicit override but retains risk evidence", () => {
  const f = feature();
  f.delivery!.signals = [signal()];
  f.delivery!.paused = true;
  assert.equal(assess(f).feature.status, "On Hold");
  assert.equal(assess(f).feature.findings[0].level, "blocked");
});
test("scope increase requests reassessment; inactivity is only a Needs Review warning", () => {
  const f = feature();
  f.updatedAt = "2026-10-25";
  assert.equal(assess(f).feature.status, "On Track");
  assert.ok(
    assess(f).feature.findings.some((x) => x.title.includes("Needs Review")),
  );
  assert.equal(outstandingActions(state(f), f, date).length, 0);
  f.delivery!.signals = [signal({ kind: "scope", impact: "warning" })];
  assert.equal(assess(f).feature.status, "Needs Assessment");
});
test("release criteria: proximity alone warns; reviewed impact escalates even without deadline", () => {
  const f = feature();
  f.target = "2026-11-03";
  assert.equal(assess(f).feature.status, "On Track");
  f.target = "";
  f.delivery!.releaseCriteriaThreat = true;
  assert.equal(assess(f).feature.status, "At Risk");
  f.stage = "Released";
  assert.equal(assess(f).feature.status, "On Track");
});
test("capacity checks require reliable estimates, references and milestone; buffer boundary is deterministic", () => {
  const f = feature();
  f.delivery!.milestones = [milestone()];
  f.delivery!.capacity = {
    remainingCriticalHours: 81,
    availableHours: 100,
    verified: true,
    milestoneId: "M",
    evidence,
  };
  assert.equal(assess(f).feature.status, "At Risk");
  f.delivery!.capacity!.remainingCriticalHours = 80;
  assert.equal(assess(f).feature.status, "On Track");
  f.delivery!.capacity!.verified = false;
  assert.equal(assess(f).feature.status, "Needs Assessment");
  assert.ok(!assess(f).feature.findings.some((x) => x.id === "capacity-F"));
  f.delivery!.capacity = undefined;
  assert.equal(assess(f).feature.status, "On Track");
});
test("story health uses impact evidence rather than unfinished work counts", () => {
  const f = feature();
  f.stories = [
    {
      id: "story",
      title: "Work",
      kind: "Engineering",
      status: "Blocked",
      assignee: "",
      requirementIds: [],
      description: "",
      ac: "",
      review: false,
      delivery: { criticalPath: true, due: "", verified: true, evidence },
    },
  ];
  assert.equal(assess(f).stories.story.status, "Blocked");
  assert.equal(assess(f).feature.status, "Blocked");
  f.stories[0].delivery!.criticalPath = false;
  assert.equal(assess(f).feature.status, "On Track");
  f.stories[0].status = "Done";
  assert.equal(assess(f).stories.story.status, "On Track");
});
test("every status supplies explanation, evidence container, affected milestone and recommendation", () => {
  const f = feature();
  f.delivery!.signals = [signal()];
  for (const a of [
    assess(f).feature,
    assess(feature()).feature,
    assess(newFeature("Unknown", "")).feature,
  ]) {
    assert.ok(a.summary && a.affectedMilestone && a.recommendation);
    assert.ok(Array.isArray(a.evidence));
    for (const finding of a.findings)
      assert.ok(
        finding.trigger && finding.action && Array.isArray(finding.evidence),
      );
  }
});
test("automatic milestone prioritizes earliest overdue date then sequence and respects prerequisites and lifecycle", () => {
  const f = feature();
  f.delivery!.milestones = [
    milestone("later"),
    milestone("early", { due: "2026-11-01", sequence: 2 }),
    milestone("first", { due: "2026-11-01", sequence: 1 }),
    milestone("qa", { due: "2026-10-20", stages: ["QA"] }),
  ];
  assert.equal(nextMilestone(f).milestone?.id, "first");
  f.delivery!.milestones[2].dependencyIds = ["later"];
  assert.equal(nextMilestone(f).milestone?.id, "early");
  assert.ok(nextMilestone(f).overdueBlocked.some((m) => m.id === "first"));
  f.delivery!.milestones[1].status = "Complete";
  assert.equal(nextMilestone(f).milestone?.id, "later");
  f.stage = "QA";
  assert.equal(nextMilestone(f).milestone?.id, "qa");
});
test("confirmed blocking signal prevents automatic milestone selection", () => {
  const f = feature();
  f.delivery!.milestones = [milestone()];
  f.delivery!.signals = [signal()];
  assert.equal(nextMilestone(f).milestone, null);
  f.delivery!.signals[0].verification = "Needs review";
  assert.equal(nextMilestone(f).milestone?.id, "M");
});
test("manual override validates available milestones, persists through lifecycle/completion and resets", () => {
  let f = feature();
  f.delivery!.milestones = [
    milestone("A"),
    milestone("B", { due: "2026-11-20" }),
  ];
  assert.throws(() => overrideMilestone(f, "invented"));
  f = overrideMilestone(f, "B");
  f.delivery!.milestones[1].status = "Complete";
  f = JSON.parse(JSON.stringify(f));
  assert.equal(nextMilestone(f).milestone?.id, "B");
  assert.match(nextMilestone(f).reason, /retained/);
  f = overrideMilestone(f, null);
  assert.equal(nextMilestone(f).milestone?.id, "A");
  f.delivery!.nextOverrideId = "missing";
  assert.equal(nextMilestone(f).milestone, null);
  assert.equal(nextMilestone(feature()).reason, "No milestone defined");
});
test("legacy normalization preserves records but never trusts old health or invents dates", () => {
  const f = feature();
  delete f.delivery;
  f.health = "Blocked";
  f.milestone = "Existing milestone";
  f.target = "2026-11-20";
  const s = normalizeState(state(f), date);
  assert.equal(s.features[0].health, "Needs Assessment");
  assert.equal(s.features[0].delivery!.milestones[0].due, "");
  assert.equal(
    s.features[0].milestone,
    "Kickoff — Requirements Collection & Research",
  );
  assert.ok(
    s.features[0].delivery!.milestones.some(
      (m) => m.name === "Existing milestone",
    ),
  );
  assert.equal(s.features[0].updatedAt, date);
  assert.deepEqual(normalizeState(s, date), s);
});
test("drag/keyboard shared ordering inserts, persists serialization and appends high priority new tasks", () => {
  let s = state();
  s.todos = [todo("A"), todo("B"), todo("C")];
  s = normalizeState(s, date);
  s = moveTask(s, "C", "A");
  assert.deepEqual(
    orderedTodos(s).map((t) => t.id),
    ["C", "A", "B"],
  );
  s = normalizeState(JSON.parse(JSON.stringify(s)), date);
  s.todos.push(todo("D", "High"));
  s = normalizeState(s, date);
  assert.deepEqual(
    orderedTodos(s).map((t) => t.id),
    ["C", "A", "B", "D"],
  );
  assert.equal(s.taskOrder!.manual, true);
  s = moveTask(s, "D", "C", ["C", "D"]);
  assert.deepEqual(
    orderedTodos(s).map((t) => t.id),
    ["D", "A", "B", "C"],
  );
});
test("warnings do not count; same action across risk sources and generated task counts once", () => {
  const f = feature();
  f.delivery!.signals = [
    signal({ id: "S1", actionKey: "shared" }),
    signal({ id: "S2", actionKey: "shared" }),
  ];
  const s = state(f);
  s.todos = [{ ...todo("T"), actionKey: "shared" }];
  assert.equal(outstandingActions(s, f, date).length, 1);
  assert.equal(outstandingActions(s, f, date)[0].taskId, "T");
});
test("completed standalone tasks disappear; completing a suggestion does not erase unresolved source obligations", () => {
  const f = feature();
  const s = state(f);
  s.todos = [todo("T")];
  assert.equal(outstandingActions(s, f, date).length, 1);
  s.todos[0].status = "Complete";
  assert.equal(outstandingActions(s, f, date).length, 0);
  f.delivery!.signals = [signal()];
  s.todos = generateTodos(s);
  s.todos.forEach((t) => (t.status = "Complete"));
  assert.equal(outstandingActions(s, f, date).length, 1);
  assert.deepEqual(generateTodos(s), s.todos);
});
test("released features stay visible for pending docs, rollout or GTM; fully complete features leave portfolio", () => {
  const f = feature();
  f.stage = "Released";
  f.gtmPending = false;
  f.rollout = "General availability";
  f.release = [];
  const s = state(f);
  assert.equal(portfolioVisible(s, f), false);
  f.rollout = "Pilot";
  assert.equal(portfolioVisible(s, f), true);
  f.rollout = "General availability";
  s.documents = [
    {
      id: "D",
      featureId: "F",
      type: "Marketing brief",
      title: "Doc",
      text: "",
      version: 1,
      status: "Draft",
      review: false,
      date,
      sourceVersion: null,
      history: [],
    },
  ];
  assert.equal(portfolioVisible(s, f), true);
  assert.equal(outstandingActions(s, f, date).length, 1);
});

test("verified warning signal is not an outstanding action", () => {
  const f = feature();
  f.delivery!.signals = [signal({ impact: "warning" })];
  assert.equal(outstandingActions(state(f), f, date).length, 0);
});
test("resolved suggested source work disappears but accepted commitment remains actionable", () => {
  const f = feature();
  f.delivery!.signals = [signal()];
  const s = state(f);
  s.todos = generateTodos(s);
  f.delivery!.signals[0].resolved = true;
  assert.equal(outstandingActions(s, f, date).length, 0);
  s.todos[0].status = "Accepted";
  assert.equal(outstandingActions(s, f, date).length, 1);
});

test("timestamp inactivity uses Cairo calendar dates and rejects invalid dates", () => {
  assert.equal(workingDays("2026-11-01T23:30:00Z", "2026-11-02"), 0);
  assert.ok(Number.isNaN(workingDays("2026-02-31", "2026-03-05")));
});
