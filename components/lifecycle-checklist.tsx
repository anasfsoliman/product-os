"use client";
import { useState } from "react";
import type { Feature } from "@/lib/domain";
import {
  changeStep,
  moveStep,
  lifecycleProgress,
  type ArtifactLink,
} from "@/lib/lifecycle";
import { outstandingActions } from "@/lib/actions";
import { useApp, Modal, Field } from "./shared";
import { NextMilestoneControl, DeliveryHealth } from "./delivery-ui";
export function LifecycleChecklist({
  f,
  save,
}: {
  f: Feature;
  save: (f: Feature, title: string, detail?: string) => void;
}) {
  const { state, nav } = useApp();
  const [editing, setEditing] = useState<string | null>(null);
  const d = f.delivery!;
  const steps = [...d.milestones].sort(
    (a, b) => a.sequence - b.sequence || a.id.localeCompare(b.id),
  );
  const progress = lifecycleProgress(f);
  const step = steps.find((m) => m.id === editing);
  const candidates: {
    kind: ArtifactLink["kind"];
    id: string;
    label: string;
    tab: string;
  }[] = [
    ...(f.draft.text
      ? [
          {
            kind: "PRD" as const,
            id: `${f.id}:prd:${f.draft.version}`,
            label: `PRD v${f.draft.version}`,
            tab: "PRD",
          },
        ]
      : []),
    ...(f.approved && f.approved.version !== f.draft.version
      ? [
          {
            kind: "PRD" as const,
            id: `${f.id}:prd:${f.approved.version}`,
            label: `Approved PRD v${f.approved.version}`,
            tab: "PRD",
          },
        ]
      : []),
    ...f.stories.map((s) => ({
      kind: "Story" as const,
      id: s.id,
      label: s.title,
      tab: "Engineering",
    })),
    ...state.documents
      .filter((x) => x.featureId === f.id)
      .map((x) => ({
        kind: "Document" as const,
        id: x.id,
        label: x.title,
        tab: "Documentation & GTM",
      })),
    ...f.decisions.map((x) => ({
      kind: "Decision" as const,
      id: x.id,
      label: x.text,
      tab: "Decisions",
    })),
    ...outstandingActions(state, f).map((x) => ({
      kind: "Action" as const,
      id: x.key,
      label: x.title,
      tab: x.tab === "Documents" ? "Documentation & GTM" : x.tab,
    })),
  ];
  const update = (id: string, patch: Parameters<typeof changeStep>[2]) =>
    save(
      changeStep(f, id, patch),
      "Lifecycle step updated",
      steps.find((m) => m.id === id)?.name,
    );
  return (
    <section
      className="panel lifecycle-panel"
      aria-label="Feature lifecycle checklist"
    >
      <div className="lifecycle-heading">
        <div>
          <h2>Feature lifecycle</h2>
          <p>
            {progress.completed} / {progress.total} applicable steps complete
            {progress.completed === progress.total
              ? " · All steps complete"
              : ""}
          </p>
        </div>
        <progress
          aria-label="Lifecycle completion"
          value={progress.completed}
          max={progress.total || 1}
        />
      </div>
      <NextMilestoneControl f={f} />
      <ol className="lifecycle-list">
        {steps.map((m, i) => (
          <li
            key={m.id}
            className={
              m.excluded
                ? "lifecycle-step excluded"
                : m.status === "Complete"
                  ? "lifecycle-step completed"
                  : "lifecycle-step"
            }
          >
            <input
              type="checkbox"
              aria-label={`Complete ${m.name}`}
              disabled={!!m.excluded}
              checked={m.status === "Complete"}
              onChange={(e) =>
                update(m.id, {
                  status: e.target.checked ? "Complete" : "Pending",
                })
              }
            />
            <div className="lifecycle-step-main">
              <span className="lifecycle-step-title">{m.name}</span>
              <div className="muted">
                {m.excluded
                  ? "Excluded"
                  : m.status === "Complete"
                    ? "Completed"
                    : "Pending"}
                {m.status === "Complete" &&
                  ` · ${m.completedAt ? new Date(m.completedAt).toLocaleString() : "Completion date not recorded (existing work)"}`}
                {m.due && ` · Due ${m.due}`}
              </div>
              {(m.links || []).map((link) => {
                const item = candidates.find(
                  (c) => c.kind === link.kind && c.id === link.id,
                );
                return (
                  <button
                    className="text-btn lifecycle-link"
                    key={link.kind + link.id}
                    onClick={() =>
                      nav(
                        item?.tab === "My To-Dos" ? "My To-Dos" : "Features",
                        f.id,
                        item?.tab ||
                          {
                            PRD: "PRD",
                            Story: "Engineering",
                            Document: "Documentation & GTM",
                            Decision: "Decisions",
                            Action: "Overview",
                          }[link.kind],
                      )
                    }
                  >
                    {link.kind}: {item?.label || link.id}{" "}
                    {!item ? "(history)" : ""}
                  </button>
                );
              })}
              {!m.excluded &&
                m.status !== "Complete" &&
                (m.due ||
                  d.dependencies.some((x) => x.milestoneId === m.id) ||
                  d.signals.some((x) => x.milestoneId === m.id)) && (
                  <DeliveryHealth f={f} scope={m.id} />
                )}
            </div>
            <div className="lifecycle-controls">
              <button
                className="btn small"
                aria-label={`Move ${m.name} up`}
                disabled={i === 0}
                onClick={() =>
                  save(
                    moveStep(f, m.id, -1),
                    "Lifecycle sequence changed",
                    m.name,
                  )
                }
              >
                ↑
              </button>
              <button
                className="btn small"
                aria-label={`Move ${m.name} down`}
                disabled={i === steps.length - 1}
                onClick={() =>
                  save(
                    moveStep(f, m.id, 1),
                    "Lifecycle sequence changed",
                    m.name,
                  )
                }
              >
                ↓
              </button>
              <button
                className="btn small"
                onClick={() => setEditing(m.id)}
                aria-label={`Edit ${m.name}`}
              >
                Edit & link
              </button>
              <button
                className="btn small"
                aria-label={`${m.excluded ? "Restore" : "Exclude"} ${m.name}`}
                onClick={() => update(m.id, { excluded: !m.excluded })}
              >
                {m.excluded ? "Restore" : "Exclude"}
              </button>
            </div>
          </li>
        ))}
      </ol>
      <details className="lifecycle-history">
        <summary>
          Lifecycle history · {(d.lifecycleHistory || []).length} changes
        </summary>
        {[...(d.lifecycleHistory || [])].reverse().map((event, i) => (
          <div key={i}>
            <strong>{event.action}</strong> ·{" "}
            {steps.find((m) => m.id === event.stepId)?.name || "Feature"} ·{" "}
            {new Date(event.at).toLocaleString()}
            <details>
              <summary>Change details</summary>
              <pre className="proposal-preview">
                {JSON.stringify(
                  { before: event.before, after: event.after },
                  null,
                  2,
                )}
              </pre>
            </details>
          </div>
        ))}
      </details>
      <Modal
        open={!!step}
        onClose={() => setEditing(null)}
        title="Customize lifecycle step"
        description="Changes apply only to this feature. Dates are optional; links never complete a step automatically."
        wide
      >
        {step && (
          <form
            key={step.id}
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const selected = form.getAll("links").map(String);
              const links = candidates
                .filter((c) => selected.includes(c.kind + ":" + c.id))
                .map(({ kind, id }) => ({ kind, id }));
              const preserved = (step.links || []).filter(
                (l) =>
                  !candidates.some((c) => c.kind === l.kind && c.id === l.id),
              );
              update(step.id, {
                name: String(form.get("name")),
                due: String(form.get("due") || ""),
                criticalPath: form.get("critical") === "on",
                links: [...preserved, ...links],
              });
              setEditing(null);
            }}
          >
            <Field label="Step name">
              <input name="name" required defaultValue={step.name} />
            </Field>
            <Field label="Optional deadline">
              <input name="due" type="date" defaultValue={step.due} />
            </Field>
            <label className="check-row">
              <input
                type="checkbox"
                name="critical"
                defaultChecked={step.criticalPath}
              />{" "}
              Confirmed critical-path impact
            </label>
            <h3>Linked artifacts and actions</h3>
            {!candidates.length && (
              <p>
                No artifacts or outstanding actions exist for this feature yet.
              </p>
            )}
            {candidates.map((c) => (
              <label className="check-row" key={c.kind + c.id}>
                <input
                  type="checkbox"
                  name="links"
                  value={c.kind + ":" + c.id}
                  defaultChecked={step.links?.some(
                    (l) => l.kind === c.kind && l.id === c.id,
                  )}
                />
                {c.kind} · {c.label}
              </label>
            ))}
            <button className="btn primary">Save step</button>
          </form>
        )}
      </Modal>
    </section>
  );
}
