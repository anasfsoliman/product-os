import {
  ensureLifecycle,
  type ArtifactLink,
  type LifecycleEvent,
} from "./lifecycle.ts";
import type { Feature, Health, Stage, State, Todo } from "./domain.ts";
export type Evidence = { ref: string; detail: string };
export type Milestone = {
  lifecycleKey?: string;
  excluded?: boolean;
  completedAt?: string | null;
  links?: ArtifactLink[];
  id: string;
  name: string;
  status: "Pending" | "In progress" | "Complete";
  due: string;
  sequence: number;
  stages: Stage[];
  dependencyIds: string[];
  storyIds: string[];
  criticalPath: boolean;
  evidence: Evidence[];
};
export type Dependency = {
  id: string;
  title: string;
  status: "Open" | "Resolved";
  critical: boolean;
  preventsProgress: boolean;
  verified: boolean;
  milestoneId: string;
  storyId?: string;
  evidence: Evidence[];
};
export type RiskSignal = {
  actionKey?: string;
  id: string;
  kind: "decision" | "blocker" | "scope" | "release";
  title: string;
  impact: "warning" | "threat" | "blocker";
  critical: boolean;
  verification: "Verified" | "Needs review" | "Dismissed";
  resolved: boolean;
  milestoneId: string;
  storyId?: string;
  evidence: Evidence[];
  action: string;
};
export type StoryDelivery = {
  criticalPath: boolean;
  due: string;
  verified: boolean;
  evidence: Evidence[];
  paused?: boolean;
};
export type DeliveryPlan = {
  lifecycleVersion?: 1;
  lifecycleHistory?: LifecycleEvent[];
  version: 1;
  paused: boolean;
  assessed: boolean;
  evidence: Evidence[];
  milestones: Milestone[];
  dependencies: Dependency[];
  signals: RiskSignal[];
  nextOverrideId: string | null;
  capacity?: {
    remainingCriticalHours: number;
    availableHours: number;
    verified: boolean;
    milestoneId: string;
    evidence: Evidence[];
  };
  releaseCriteriaThreat: boolean;
};
export type RiskConfig = {
  deadlineDays: number;
  inactivityDays: number;
  bufferPercent: number;
  workdays: number[];
};
export const DEFAULT_RISK_CONFIG: RiskConfig = {
  deadlineDays: 5,
  inactivityDays: 5,
  bufferPercent: 20,
  workdays: [0, 1, 2, 3, 4],
};
export type Finding = {
  actionKey?: string;
  id: string;
  title: string;
  level: "warning" | "risk" | "blocked" | "assessment";
  trigger: string;
  evidence: Evidence[];
  milestoneId: string;
  action: string;
  actionable: boolean;
  critical: boolean;
  verified: boolean;
  sourceSignalId?: string;
  overdue?: boolean;
  storyId?: string;
};
export type Assessment = {
  status: Health;
  summary: string;
  findings: Finding[];
  evidence: Evidence[];
  affectedMilestone: string;
  recommendation: string;
};
export type DeliveryAssessment = {
  feature: Assessment;
  milestones: Record<string, Assessment>;
  stories: Record<string, Assessment>;
};
export type TaskOrdering = { ids: string[]; manual: boolean };
export const emptyDelivery = (): DeliveryPlan => ({
  version: 1,
  paused: false,
  assessed: false,
  evidence: [],
  milestones: [],
  dependencies: [],
  signals: [],
  nextOverrideId: null,
  releaseCriteriaThreat: false,
});
function dateMs(value: string) {
  let d = value;
  if (value.length > 10) {
    const timestamp = new Date(value);
    if (!Number.isFinite(timestamp.getTime())) return NaN;
    d = timestamp.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return NaN;
  const ms = Date.parse(d + "T12:00:00Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === d
    ? ms
    : NaN;
}
/** Working dates after start, through end, in a date-only calendar. Holidays are not inferred. */
export function workingDays(
  start: string,
  end: string,
  workdays = DEFAULT_RISK_CONFIG.workdays,
): number {
  const a = dateMs(start),
    b = dateMs(end);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  if (b < a) return -workingDays(end, start, workdays);
  let count = 0;
  for (let t = a + 86400000; t <= b; t += 86400000)
    if (workdays.includes(new Date(t).getUTCDay())) count++;
  return count;
}
export function validateConfig(c: RiskConfig): RiskConfig {
  if (
    !Number.isInteger(c.deadlineDays) ||
    c.deadlineDays < 1 ||
    c.deadlineDays > 60 ||
    !Number.isInteger(c.inactivityDays) ||
    c.inactivityDays < 1 ||
    c.inactivityDays > 60 ||
    !Number.isFinite(c.bufferPercent) ||
    c.bufferPercent < 0 ||
    c.bufferPercent > 100
  )
    throw Error("Use 1–60 working days and a 0–100% buffer.");
  if (
    !c.workdays.length ||
    c.workdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)
  )
    throw Error("Invalid workweek");
  return c;
}
export function milestoneActionable(f: Feature, m: Milestone): boolean {
  const d = f.delivery || emptyDelivery();
  return (
    m.status !== "Complete" &&
    !m.excluded &&
    (!m.stages.length || m.stages.includes(f.stage)) &&
    m.dependencyIds.every((id) =>
      d.milestones.some((x) => x.id === id && x.status === "Complete"),
    ) &&
    !d.dependencies.some(
      (x) =>
        x.milestoneId === m.id &&
        x.status === "Open" &&
        x.critical &&
        x.preventsProgress &&
        x.verified &&
        x.evidence.length > 0,
    ) &&
    !d.signals.some(
      (x) =>
        x.milestoneId === m.id &&
        !x.resolved &&
        x.verification === "Verified" &&
        x.evidence.length > 0 &&
        x.critical &&
        x.impact === "blocker",
    )
  );
}
export function nextMilestone(f: Feature): {
  milestone: Milestone | null;
  manual: boolean;
  reason: string;
  overdueBlocked: Milestone[];
} {
  const d = f.delivery || emptyDelivery();
  if (d.lifecycleVersion === 1) {
    const applicable = d.milestones
      .filter((m) => !m.excluded)
      .sort((a, b) => a.sequence - b.sequence || a.id.localeCompare(b.id));
    const automatic = applicable.find((m) => m.status !== "Complete") || null;
    const override = applicable.find((m) => m.id === d.nextOverrideId);
    const milestone = override || automatic;
    return {
      milestone,
      manual: !!d.nextOverrideId,
      overdueBlocked: [],
      reason: !automatic
        ? "All steps complete"
        : override
          ? "Manual override"
          : d.nextOverrideId
            ? "Override retained but excluded or unavailable; showing automatic next step until restored or reset."
            : "First applicable incomplete step in sequence",
    };
  }
  const ranked = d.milestones
    .filter((m) => m.status !== "Complete")
    .sort(
      (a, b) =>
        (a.due || "9999").localeCompare(b.due || "9999") ||
        a.sequence - b.sequence ||
        a.id.localeCompare(b.id),
    );
  // An override is retained even if completion/dependencies later make it non-actionable; show that explicitly.
  const override = d.nextOverrideId
    ? d.milestones.find((m) => m.id === d.nextOverrideId)
    : null;
  const milestone = d.nextOverrideId
    ? override || null
    : ranked.find((m) => milestoneActionable(f, m)) || null;
  return {
    milestone,
    manual: !!d.nextOverrideId,
    reason: override
      ? milestoneActionable(f, override)
        ? "Manual override"
        : "Manual override retained; milestone is complete, dependency-blocked or outside the current lifecycle"
      : d.nextOverrideId
        ? "The overridden milestone is unavailable. Reset to automatic."
        : milestone
          ? "Earliest actionable deadline, then configured sequence"
          : d.milestones.length
            ? "No actionable milestone; review dependencies and lifecycle eligibility"
            : "No milestone defined",
    overdueBlocked: ranked.filter((m) => !milestoneActionable(f, m)),
  };
}
export function overrideMilestone(f: Feature, id: string | null): Feature {
  const d = f.delivery || emptyDelivery();
  if (
    id &&
    !d.milestones.some(
      (m) =>
        m.id === id &&
        (d.lifecycleVersion === 1 ? !m.excluded : milestoneActionable(f, m)),
    )
  )
    throw Error("Choose a valid incomplete actionable milestone.");
  return {
    ...f,
    delivery: {
      ...d,
      nextOverrideId: id,
      lifecycleHistory: [
        ...(d.lifecycleHistory || []),
        {
          stepId: id || "",
          at: new Date().toISOString(),
          action: id
            ? "Next milestone overridden"
            : "Next milestone reset to Automatic",
          before: d.nextOverrideId,
          after: id,
        },
      ],
    },
  };
}
function outcome(
  findings: Finding[],
  reliable: boolean,
  paused: boolean,
  evidence: Evidence[],
  milestoneId = "",
): Assessment {
  let status: Health = paused
    ? "On Hold"
    : findings.some((x) => x.verified && x.level === "blocked")
      ? "Blocked"
      : findings.some((x) => x.verified && x.level === "risk")
        ? "At Risk"
        : !reliable || findings.some((x) => x.level === "assessment")
          ? "Needs Assessment"
          : "On Track";
  const primary =
    findings.find(
      (x) =>
        x.verified && x.level === (status === "Blocked" ? "blocked" : "risk"),
    ) || findings[0];
  return {
    status,
    summary: paused
      ? "Manually paused; detected risks remain visible."
      : status === "On Track"
        ? "No identified delivery threats in the reviewed evidence. Warnings do not automatically escalate health."
        : status === "Needs Assessment"
          ? "Insufficient reliable delivery evidence; review the missing or unverified inputs."
          : primary?.trigger || "Review delivery evidence.",
    findings,
    evidence,
    affectedMilestone:
      primary?.milestoneId || milestoneId || "Feature / release",
    recommendation: paused
      ? "Review the pause and resume explicitly when ready."
      : primary?.action || "Continue monitoring the reviewed delivery plan.",
  };
}
export function assessDelivery(
  f: Feature,
  config = DEFAULT_RISK_CONFIG,
  asOf = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }),
): DeliveryAssessment {
  const raw = f.delivery || emptyDelivery();
  const d = {
    ...raw,
    dependencies: raw.dependencies.map((x) => ({
      ...x,
      verified: x.verified && x.evidence.length > 0,
    })),
    signals: raw.signals.map((x) => ({
      ...x,
      verification:
        x.verification === "Verified" && !x.evidence.length
          ? ("Needs review" as const)
          : x.verification,
    })),
  };
  const findings: Finding[] = [];
  const stories: Record<string, Assessment> = {};
  const milestones: Record<string, Assessment> = {};
  const make = (x: Finding) => {
    findings.push(x);
    return x;
  };
  const active = d.milestones.filter(
    (m) => m.status !== "Complete" && !m.excluded,
  );
  const activeRef = (id: string) =>
    !id ||
    !d.milestones.some(
      (m) => m.id === id && (m.excluded || m.status === "Complete"),
    );
  for (const dep of d.dependencies.filter(
    (x) => x.status === "Open" && activeRef(x.milestoneId),
  ))
    make({
      id: dep.id,
      title: dep.title,
      level:
        dep.verified && dep.critical
          ? dep.preventsProgress
            ? "blocked"
            : "risk"
          : "warning",
      trigger: dep.verified
        ? `${dep.critical ? "Critical" : "Non-critical"} dependency ${dep.preventsProgress ? "prevents progress" : "remains unresolved"}.`
        : "Dependency impact is unverified; review required.",
      evidence: dep.evidence,
      milestoneId: dep.milestoneId,
      storyId: dep.storyId,
      action: dep.preventsProgress
        ? "Resolve the dependency or agree an evidenced alternative."
        : "Confirm dependency owner and delivery impact.",
      actionable: dep.verified && dep.critical,
      critical: dep.critical,
      verified: dep.verified,
    });
  for (const s of d.signals.filter(
    (x) =>
      !x.resolved && x.verification !== "Dismissed" && activeRef(x.milestoneId),
  ))
    make({
      actionKey: s.actionKey,
      id: s.id,
      title: s.title,
      level:
        s.verification !== "Verified"
          ? "warning"
          : s.kind === "scope"
            ? "assessment"
            : s.impact === "blocker" && s.critical
              ? "blocked"
              : s.impact === "threat" && s.critical
                ? "risk"
                : "warning",
      trigger:
        s.verification !== "Verified"
          ? "AI-inferred or unverified signal; review required before changing health."
          : s.kind === "scope"
            ? "Scope increased; reassess critical-path impact and capacity."
            : `${s.kind === "decision" ? "Unresolved decision" : s.kind === "release" ? "Incomplete release criteria" : "Confirmed blocker"}${s.impact === "blocker" ? " prevents progress" : s.impact === "threat" ? " threatens delivery" : " requires review"}.`,
      evidence: s.evidence,
      milestoneId: s.milestoneId,
      storyId: s.storyId,
      action: s.action,
      actionable:
        s.verification === "Verified" &&
        s.critical &&
        s.kind !== "scope" &&
        s.impact !== "warning",
      critical: s.critical,
      verified: s.verification === "Verified",
      sourceSignalId: s.id,
    });
  for (const s of f.stories) {
    const linkedSteps = d.milestones.filter((m) => m.storyIds.includes(s.id));
    if (
      linkedSteps.length &&
      linkedSteps.every((m) => m.excluded || m.status === "Complete")
    )
      continue;
    const sd = s.delivery
      ? {
          ...s.delivery,
          verified: s.delivery.verified && s.delivery.evidence.length > 0,
        }
      : undefined;
    const own = findings.filter((x) => x.storyId === s.id);
    const done = s.status === "Done";
    if (!done && s.status === "Blocked")
      own.push({
        id: `story-${s.id}`,
        title: s.title,
        level: sd?.verified ? "blocked" : "assessment",
        trigger: sd?.verified
          ? "Story progress is confirmed blocked."
          : "Blocked story has no verified impact assessment.",
        evidence: sd?.evidence || [],
        milestoneId:
          d.milestones.find(
            (m) =>
              !m.excluded &&
              m.status !== "Complete" &&
              m.storyIds.includes(s.id),
          )?.id || "",
        storyId: s.id,
        action: "Resolve the story blocker and verify critical-path impact.",
        actionable: !!sd?.verified,
        critical: !!sd?.criticalPath,
        verified: !!sd?.verified,
      });
    if (!done && sd?.due && sd.verified && dateMs(sd.due) < dateMs(asOf))
      own.push({
        id: `story-overdue-${s.id}`,
        title: "Story deadline overdue",
        level: "risk",
        trigger: `Story target ${sd.due} passed with work unfinished.`,
        evidence: sd.evidence,
        milestoneId:
          d.milestones.find(
            (m) =>
              !m.excluded &&
              m.status !== "Complete" &&
              m.storyIds.includes(s.id),
          )?.id || "",
        storyId: s.id,
        action: "Replan the story and confirm affected milestone impact.",
        actionable: true,
        critical: sd.criticalPath,
        verified: true,
        overdue: true,
      });
    stories[s.id] = outcome(
      done ? [] : own,
      done || !!sd?.verified,
      !!sd?.paused,
      sd?.evidence || [],
    );
    for (const x of own)
      if (!findings.some((y) => y.id === x.id) && !done) make(x);
  }
  for (const m of active) {
    const missingDeps = m.dependencyIds.filter(
      (id) => !d.milestones.some((x) => x.id === id),
    );
    if (missingDeps.length)
      make({
        id: `missing-dependency-${m.id}`,
        title: "Milestone dependency data is missing",
        level: "assessment",
        trigger: `Missing milestones: ${missingDeps.join(", ")}`,
        evidence: m.evidence,
        milestoneId: m.id,
        action: "Restore or correct the dependency references.",
        actionable: false,
        critical: m.criticalPath,
        verified: true,
      });
    const missingStories = m.storyIds.filter(
      (id) => !f.stories.some((x) => x.id === id),
    );
    if (missingStories.length)
      make({
        id: `missing-story-${m.id}`,
        title: "Linked work is missing",
        level: "assessment",
        trigger: `Missing stories: ${missingStories.join(", ")}`,
        evidence: m.evidence,
        milestoneId: m.id,
        action: "Verify the milestone work links.",
        actionable: false,
        critical: m.criticalPath,
        verified: true,
      });
    if (m.due && dateMs(m.due) < dateMs(asOf))
      make({
        id: `overdue-${m.id}`,
        title: `Overdue: ${m.name}`,
        level: "risk",
        trigger: `Milestone deadline ${m.due} passed; milestone is ${m.status.toLowerCase()}.`,
        evidence: [
          ...m.evidence,
          { ref: m.id, detail: `Recorded deadline: ${m.due}` },
        ],
        milestoneId: m.id,
        action:
          "Resolve overdue work or explicitly agree a revised milestone deadline.",
        actionable: true,
        critical: m.criticalPath,
        verified: true,
        overdue: true,
      });
    else if (
      m.due &&
      workingDays(asOf, m.due, config.workdays) <= config.deadlineDays
    )
      make({
        id: `near-${m.id}`,
        title: `Deadline approaching: ${m.name}`,
        level: "warning",
        trigger: `Incomplete milestone is due within ${config.deadlineDays} working days. Proximity alone does not establish a delivery threat.`,
        evidence: [
          { ref: m.id, detail: `Deadline ${m.due}; status ${m.status}` },
        ],
        milestoneId: m.id,
        action:
          "Review remaining critical-path work; escalate only with evidence of impact.",
        actionable: false,
        critical: m.criticalPath,
        verified: true,
      });
  }
  const releaseIncomplete = f.release.filter((c) => !c.done);
  const releaseDate = f.target;
  const pendingRelease = !["Released", "GTM Complete"].includes(f.stage);
  if (pendingRelease && releaseIncomplete.length) {
    const overdue = dateMs(releaseDate) < dateMs(asOf);
    const near =
      workingDays(asOf, releaseDate, config.workdays) <= config.deadlineDays;
    if (
      overdue ||
      near ||
      d.releaseCriteriaThreat ||
      f.stage === "Ready for release"
    )
      make({
        id: `release-${f.id}`,
        title: "Release criteria incomplete",
        level: overdue || d.releaseCriteriaThreat ? "risk" : "warning",
        trigger: overdue
          ? `Release target ${releaseDate} passed with incomplete release criteria.`
          : d.releaseCriteriaThreat
            ? "Reviewed incomplete release criteria threaten the release."
            : "Incomplete release criteria require review; a threat has not been confirmed.",
        evidence: [
          {
            ref: `${f.id}/release`,
            detail: `Target ${releaseDate || "not set"}; incomplete: ${releaseIncomplete.map((x) => x.label).join(", ")}`,
          },
        ],
        milestoneId: "release",
        action:
          "Review missing release criteria and confirm or resolve delivery impact.",
        actionable: overdue || d.releaseCriteriaThreat,
        critical: true,
        verified: true,
        overdue,
      });
  }
  const cap = d.capacity;
  if (cap && activeRef(cap.milestoneId)) {
    const m = d.milestones.find((m) => m.id === cap.milestoneId);
    const valid =
      cap.verified &&
      cap.evidence.length > 0 &&
      Number.isFinite(cap.remainingCriticalHours) &&
      cap.remainingCriticalHours >= 0 &&
      Number.isFinite(cap.availableHours) &&
      cap.availableHours >= 0 &&
      !!m &&
      m.status !== "Complete";
    if (
      valid &&
      cap.remainingCriticalHours >
        cap.availableHours * (1 - config.bufferPercent / 100)
    )
      make({
        id: `capacity-${f.id}`,
        title: "Critical-path capacity shortfall",
        level: "risk",
        trigger: `${cap.remainingCriticalHours}h of remaining critical-path effort exceeds ${Number((cap.availableHours * (1 - config.bufferPercent / 100)).toFixed(2))}h of usable capacity after reserving ${config.bufferPercent}% buffer from ${cap.availableHours}h.`,
        evidence: cap.evidence,
        milestoneId: cap.milestoneId,
        action:
          "Review scope, staffing or the milestone target using the verified estimates.",
        actionable: true,
        critical: true,
        verified: true,
      });
    else if (!valid && (!m || m.status !== "Complete"))
      make({
        id: `capacity-unverified-${f.id}`,
        title: "Capacity assessment unavailable",
        level: "assessment",
        trigger:
          "Estimate/capacity inputs are missing, invalid or unverified. No schedule calculation was made.",
        evidence: cap.evidence,
        milestoneId: cap.milestoneId,
        action:
          "Verify the effort, capacity, evidence and milestone before assessing schedule feasibility.",
        actionable: false,
        critical: true,
        verified: false,
      });
  }
  if (workingDays(f.updatedAt, asOf, config.workdays) >= config.inactivityDays)
    make({
      id: `inactive-${f.id}`,
      title: "Needs Review · no meaningful activity",
      level: "warning",
      trigger: `No meaningful activity for at least ${config.inactivityDays} working days; last recorded ${f.updatedAt.slice(0, 10)}.`,
      evidence: [{ ref: `${f.id}/activity`, detail: f.update }],
      milestoneId: "",
      action:
        "Check whether work is progressing and record a meaningful update.",
      actionable: false,
      critical: false,
      verified: true,
    });
  const reliable = d.assessed && d.evidence.length > 0;
  if (!reliable)
    make({
      id: `evidence-${f.id}`,
      title: "Delivery evidence incomplete",
      level: "assessment",
      trigger:
        "No reviewed delivery baseline is recorded. Existing health labels and incomplete story counts are not reliable risk evidence.",
      evidence: d.evidence,
      milestoneId: "",
      action:
        "Review milestone dates, dependencies, critical-path work and decisions.",
      actionable: false,
      critical: false,
      verified: true,
    });
  for (const m of d.milestones) {
    const linked = findings.filter(
      (x) =>
        x.milestoneId === m.id ||
        (!!x.storyId && m.storyIds.includes(x.storyId)),
    );
    milestones[m.id] = outcome(
      m.status === "Complete" || m.excluded ? [] : linked,
      (reliable && m.evidence.length > 0) || m.status === "Complete",
      d.paused,
      m.evidence,
      m.id,
    );
  }
  const propagated = findings.map((x) =>
    x.level === "blocked" || x.level === "risk"
      ? x.critical
        ? x
        : {
            ...x,
            level: "warning" as const,
            trigger:
              x.trigger +
              " No confirmed critical-path impact on feature delivery.",
          }
      : x,
  );
  return {
    feature: outcome(propagated, reliable, d.paused, d.evidence),
    milestones,
    stories,
  };
}
export function migrateFeature(f: Feature): Feature {
  if (f.delivery) return f;
  const d = emptyDelivery();
  d.paused = f.health === "On Hold";
  // Preserve actual legacy names without inventing a deadline or using the release target as a milestone deadline.
  if (f.milestone && f.milestone !== "No milestone defined")
    d.milestones = [
      {
        id: `${f.id}-legacy-m1`,
        name: f.milestone,
        status: "Pending",
        due: "",
        sequence: 1,
        stages: [],
        dependencyIds: [],
        storyIds: [],
        criticalPath: false,
        evidence: [
          {
            ref: `${f.id}/legacy`,
            detail:
              "Migrated existing milestone name; timing and critical-path impact unassessed.",
          },
        ],
      },
    ];
  d.dependencies = f.dependencies.map((title, i) => ({
    id: `${f.id}-dep-${i}`,
    title,
    status: "Open",
    critical: false,
    preventsProgress: false,
    verified: false,
    milestoneId: "",
    evidence: [
      {
        ref: `${f.id}/legacy`,
        detail: "Existing dependency note; impact requires review.",
      },
    ],
  }));
  return { ...f, delivery: d };
}
export function orderedTodos(s: State): Todo[] {
  const ids = s.taskOrder?.ids || [];
  const rank = new Map(ids.map((id, i) => [id, i]));
  return [...s.todos].sort(
    (a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity),
  );
}
export function syncTaskOrder(s: State): State {
  const existing = new Set(s.todos.map((t) => t.id));
  const prev = [...new Set(s.taskOrder?.ids || [])].filter((id) =>
    existing.has(id),
  );
  const seen = new Set(prev);
  const added = s.todos
    .filter((t) => !seen.has(t.id))
    .sort(
      (a, b) =>
        ({ High: 0, Medium: 1, Low: 2 })[a.priority] -
          { High: 0, Medium: 1, Low: 2 }[b.priority] ||
        a.id.localeCompare(b.id),
    );
  return {
    ...s,
    taskOrder: {
      manual: s.taskOrder?.manual || false,
      ids: [...prev, ...added.map((t) => t.id)],
    },
  };
}
/** Reorder the visible subset by insertion, leaving filtered-out priorities in place. */
export function moveTask(
  s: State,
  activeId: string,
  targetId: string,
  visibleIds?: string[],
): State {
  const normalized = syncTaskOrder(s);
  const ids = [...normalized.taskOrder!.ids];
  const visible = new Set(visibleIds || ids);
  const slots = ids
    .map((id, i) => (visible.has(id) ? i : -1))
    .filter((i) => i >= 0);
  const moving = slots.map((i) => ids[i]);
  const from = moving.indexOf(activeId),
    to = moving.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return normalized;
  moving.splice(to, 0, moving.splice(from, 1)[0]);
  slots.forEach((slot, i) => (ids[slot] = moving[i]));
  return { ...normalized, taskOrder: { ids, manual: true } };
}
export function normalizeState(s: State, asOf?: string): State {
  const config = validateConfig(s.riskConfig || DEFAULT_RISK_CONFIG);
  const features = s.features.map((original) => {
    const legacyStages: Record<string, string> = { Requirements: "PRD", Planned: "Alignment", "Ready for Release": "Ready for release", "GTM Complete": "Released" };
    const migrated = { ...original, stage: (legacyStages[original.stage] || original.stage) as Feature["stage"] };
    const f = ensureLifecycle(migrateFeature(migrated));
    const assessment = assessDelivery(f, config, asOf);
    return {
      ...f,
      health: assessment.feature.status,
      milestone:
        nextMilestone(f).milestone?.name ||
        (f.delivery?.lifecycleVersion === 1
          ? nextMilestone(f).reason
          : f.delivery?.milestones.length
            ? "No actionable milestone"
            : "No milestone defined"),
    };
  });
  return syncTaskOrder({ ...s, features, riskConfig: config });
}
