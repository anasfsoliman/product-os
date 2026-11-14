import type { Feature } from "./domain.ts";
import type { Milestone } from "./delivery.ts";
export const LIFECYCLE_TEMPLATE = Object.freeze(
  [
    ["kickoff", "Kickoff — Requirements Collection & Research"],
    ["prd", "PRD"],
    ["prototype", "Prototype"],
    ["cpo", "CPO Alignment"],
    ["tech", "Tech Alignment"],
    ["commercial", "Commercial / Growth Alignment"],
    ["estimation", "Tech & Design Estimation"],
    ["design", "Design Implementation"],
    ["alignment", "CPO / Commercial / Growth Alignment"],
    ["implementation", "Tech Implementation"],
    ["qa", "QA"],
    ["uat", "UAT"],
    ["documentation", "Documentation & Marketing Brief"],
    ["release", "Release / GTM Meeting"],
  ].map(([key, name]) => Object.freeze({ key, name })),
);
export type ArtifactLink = {
  kind: "PRD" | "Story" | "Document" | "Decision" | "Action";
  id: string;
};
export type LifecycleEvent = {
  stepId: string;
  at: string;
  action: string;
  before: unknown;
  after: unknown;
};
export function lifecycleSteps(featureId: string): Milestone[] {
  return LIFECYCLE_TEMPLATE.map((t, i) => ({
    id: `${featureId}-step-${t.key}`,
    lifecycleKey: t.key,
    name: t.name,
    sequence: i + 1,
    status: "Pending",
    excluded: false,
    completedAt: null,
    due: "",
    links: [],
    stages: [],
    dependencyIds: [],
    storyIds: [],
    criticalPath: false,
    evidence: [],
  }));
}
export function ensureLifecycle(f: Feature): Feature {
  if (f.delivery?.lifecycleVersion === 1) return f;
  if (!f.delivery) throw Error("Migrate delivery before lifecycle");
  const existing = f.delivery.milestones;
  const used = new Set<string>();
  const steps = lifecycleSteps(f.id).map((step) => {
    const match = existing.find((m) => !used.has(m.id) && m.name === step.name);
    if (!match) return step;
    used.add(match.id);
    return {
      ...step,
      ...match,
      lifecycleKey: step.lifecycleKey,
      sequence: step.sequence,
    };
  });
  // Preserve every unmatched legacy milestone, ID, status, date, link and override. Never infer completion from stage/artifacts.
  steps.push(
    ...existing
      .filter((m) => !used.has(m.id))
      .map((m, i) => ({
        ...m,
        lifecycleKey: "legacy:" + m.id,
        sequence: steps.length + i + 1,
      })),
  );
  return {
    ...f,
    delivery: {
      ...f.delivery,
      lifecycleVersion: 1,
      milestones: steps.map((m) => ({
        ...m,
        links: [
          ...(m.links || []),
          ...m.storyIds
            .filter(
              (id) => !m.links?.some((l) => l.kind === "Story" && l.id === id),
            )
            .map((id) => ({ kind: "Story" as const, id })),
        ],
      })),
      lifecycleHistory: [
        ...(f.delivery.lifecycleHistory || []),
        {
          stepId: "",
          at: new Date().toISOString(),
          action: "Lifecycle template added; legacy work preserved",
          before: existing.map((m) => m.id),
          after: steps.map((m) => m.id),
        },
      ],
    },
  };
}
export function lifecycleProgress(f: Feature) {
  const applicable = (f.delivery?.milestones || []).filter((m) => !m.excluded);
  return {
    completed: applicable.filter((m) => m.status === "Complete").length,
    total: applicable.length,
  };
}
export function changeStep(
  f: Feature,
  id: string,
  patch: Partial<
    Pick<
      Milestone,
      | "status"
      | "excluded"
      | "due"
      | "name"
      | "criticalPath"
      | "links"
      | "dependencyIds"
    >
  >,
  at = new Date().toISOString(),
): Feature {
  const d = f.delivery!;
  const before = d.milestones.find((m) => m.id === id);
  if (!before) throw Error("Step not found");
  if (patch.status && before.excluded)
    throw Error("Restore this step before changing completion");
  if (patch.name !== undefined && !patch.name.trim())
    throw Error("Step name is required");
  const after = { ...before, ...patch };
  if (patch.status && patch.status !== before.status)
    after.completedAt = patch.status === "Complete" ? at : null;
  if (patch.links)
    after.storyIds = [
      ...new Set([
        ...before.storyIds.filter(
          (id) => !before.links?.some((l) => l.kind === "Story" && l.id === id),
        ),
        ...patch.links.filter((l) => l.kind === "Story").map((l) => l.id),
      ]),
    ];
  return {
    ...f,
    delivery: {
      ...d,
      milestones: d.milestones.map((m) => (m.id === id ? after : m)),
      lifecycleHistory: [
        ...(d.lifecycleHistory || []),
        {
          stepId: id,
          at,
          action:
            patch.excluded !== undefined
              ? patch.excluded
                ? "Excluded"
                : "Restored"
              : patch.status
                ? patch.status === "Complete"
                  ? "Completed"
                  : "Reopened"
                : "Step updated",
          before,
          after,
        },
      ],
    },
  };
}
export function moveStep(
  f: Feature,
  id: string,
  direction: -1 | 1,
  at = new Date().toISOString(),
): Feature {
  const d = f.delivery!;
  const ordered = [...d.milestones].sort((a, b) => a.sequence - b.sequence);
  const from = ordered.findIndex((m) => m.id === id),
    to = from + direction;
  if (from < 0 || to < 0 || to >= ordered.length) return f;
  [ordered[from], ordered[to]] = [ordered[to], ordered[from]];
  return {
    ...f,
    delivery: {
      ...d,
      milestones: ordered.map((m, i) => ({ ...m, sequence: i + 1 })),
      lifecycleHistory: [
        ...(d.lifecycleHistory || []),
        {
          stepId: id,
          at,
          action: "Sequence changed",
          before: d.milestones.map((m) => [m.id, m.sequence]),
          after: ordered.map((m) => m.id),
        },
      ],
    },
  };
}
