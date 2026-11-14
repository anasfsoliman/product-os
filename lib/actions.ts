import type { Feature, State } from "./domain.ts";
import { assessDelivery } from "./delivery.ts";
export type OutstandingAction = {
  key: string;
  title: string;
  detail: string;
  tab: string;
  critical: boolean;
  overdue: boolean;
  sourceIds: string[];
  taskId?: string;
};
export function outstandingActions(
  state: State,
  f: Feature,
  asOf = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }),
): OutstandingAction[] {
  const map = new Map<string, OutstandingAction>();
  const add = (a: OutstandingAction) => {
    const old = map.get(a.key);
    map.set(
      a.key,
      old
        ? {
            ...old,
            critical: old.critical || a.critical,
            overdue: old.overdue || a.overdue,
            sourceIds: [...new Set([...old.sourceIds, ...a.sourceIds])],
            taskId: a.taskId || old.taskId,
          }
        : a,
    );
  };
  for (const action of f.sourceActions || []) {
    if (!action.done) add({key: action.id, title: action.text, detail: action.url,
      tab: "Overview", critical: false, overdue: false, sourceIds: [action.sourceId]});
  }
  for (const x of assessDelivery(
    f,
    state.riskConfig,
    asOf,
  ).feature.findings.filter((x) => x.actionable))
    add({
      key: x.actionKey || x.id,
      title: x.title,
      detail: x.action,
      tab: "Release",
      critical: x.critical,
      overdue: !!x.overdue,
      sourceIds: x.evidence.map((e) => e.ref),
    });
  if (f.draft.status === "Draft" && f.draft.text)
    add({
      key: `todo-prd-${f.id}`,
      title: "Review PRD",
      detail: `Version ${f.draft.version} awaits review.`,
      tab: "PRD",
      critical: false,
      overdue: false,
      sourceIds: [],
    });
  if (
    ["Released", "GTM Complete"].includes(f.stage) &&
    (f.gtmPending ||
      f.rollout !== "General availability" ||
      f.release.some((c) => !c.done))
  )
    add({
      key: `todo-gtm-${f.id}`,
      title: "Complete launch follow-up",
      detail: "Review remaining rollout and GTM checklist items.",
      tab: "Release",
      critical: false,
      overdue: false,
      sourceIds: [],
    });
  for (const d of state.documents.filter(
    (d) => d.featureId === f.id && (d.status !== "Approved" || d.review),
  ))
    add({
      key: `doc-${d.id}`,
      title: `Review ${d.title}`,
      detail: "Documentation needs approval or scope review.",
      tab: "Documents",
      critical: false,
      overdue: false,
      sourceIds: [d.id],
    });
  for (const d of f.decisions.filter((d) => d.status === "Proposed")) {
    // A linked risk signal already describes this same decision.
    if (
      f.delivery?.signals.some(
        (s) => !s.resolved && s.evidence.some((e) => e.ref === d.id),
      )
    )
      continue;
    add({
      key: d.id,
      title: d.text,
      detail: "Confirm or revise the proposed decision.",
      tab: "Decisions",
      critical: false,
      overdue: false,
      sourceIds: [d.id],
    });
  }
  for (const t of state.todos.filter(
    (t) => t.featureId === f.id && ["Suggested", "Accepted"].includes(t.status),
  )) {
    // A resolved source no longer creates actionable suggested work.
    // Accepted tasks remain explicit personal commitments until completed.
    if (t.actionKey && t.status === "Suggested" && !map.has(t.actionKey))
      continue;
    // Legacy aggregate risk recommendations duplicate concrete findings.
    if (
      t.id === `todo-risk-${f.id}` &&
      [...map.values()].some((a) => a.critical)
    )
      continue;
    add({
      key: t.actionKey || t.id,
      title: t.title,
      detail: t.action,
      tab: "My To-Dos",
      critical: t.critical === true,
      overdue: !!t.due && t.due < asOf,
      sourceIds: t.sourceIds,
      taskId: t.id,
    });
  }
  return [...map.values()].sort(
    (a, b) =>
      Number(b.critical || b.overdue) - Number(a.critical || a.overdue) ||
      a.key.localeCompare(b.key),
  );
}
export function portfolioVisible(state: State, f: Feature): boolean {
  if (!["Released", "GTM Complete"].includes(f.stage)) return true;
  return (
    f.gtmPending ||
    f.rollout !== "General availability" ||
    f.release.some((c) => !c.done) ||
    state.documents.some(
      (d) => d.featureId === f.id && (d.status !== "Approved" || d.review),
    )
  );
}
