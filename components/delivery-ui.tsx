"use client";
import { useState } from "react";
import { AlertCircle } from "lucide-react";
import { useApp, Modal, HealthBadge, Field, dateLabel } from "./shared";
import { id, now, STAGES, type Feature } from "@/lib/domain";
import {
  assessDelivery,
  emptyDelivery,
  nextMilestone,
  milestoneActionable,
  overrideMilestone,
  DEFAULT_RISK_CONFIG,
  validateConfig,
  type DeliveryPlan,
  type Milestone,
  type RiskSignal,
} from "@/lib/delivery";
import { outstandingActions } from "@/lib/actions";

function useDelivery(f: Feature) {
  const { update } = useApp();
  return (d: DeliveryPlan) => {
    if (
      d.lifecycleVersion === 1 &&
      JSON.stringify(d.milestones) !== JSON.stringify(f.delivery?.milestones)
    ) {
      const at = new Date().toISOString();
      d = {
        ...d,
        milestones: d.milestones.map((m) => ({
          ...m,
          lifecycleKey: m.lifecycleKey || "custom:" + m.id,
          completedAt:
            m.status !==
            f.delivery?.milestones.find((x) => x.id === m.id)?.status
              ? m.status === "Complete"
                ? at
                : null
              : m.completedAt,
        })),
        lifecycleHistory: [
          ...(d.lifecycleHistory || []),
          {
            stepId: "",
            at,
            action: "Lifecycle milestones updated",
            before: f.delivery?.milestones,
            after: d.milestones,
          },
        ],
      };
    }
    return update((s) => ({
      ...s,
      features: s.features.map((x) =>
        x.id === f.id
          ? {
              ...x,
              delivery: d,
              updatedAt: now(),
              update: "Delivery evidence updated",
            }
          : x,
      ),
    }));
  };
}
export function DeliveryHealth({ f, scope }: { f: Feature; scope?: string }) {
  const { state } = useApp();
  const [open, setOpen] = useState(false);
  const a = assessDelivery(f, state.riskConfig);
  const assessment = scope
    ? a.stories[scope] || a.milestones[scope] || a.feature
    : a.feature;
  const save = useDelivery(f);
  const d = f.delivery || emptyDelivery();
  return (
    <>
      <button
        type="button"
        className="health-control"
        aria-label={`Review ${scope || f.name} delivery risk: ${assessment.status}`}
        onClick={() => setOpen(true)}
      >
        <HealthBadge health={assessment.status} />
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Delivery assessment · ${scope || f.name}`}
        description="Deterministic rules using local mock evidence. Inferred signals require explicit review."
        wide
      >
        <HealthBadge health={assessment.status} />
        <p>{assessment.summary}</p>
        <p>
          <strong>Affected milestone: </strong>
          {d.milestones.find((m) => m.id === assessment.affectedMilestone)
            ?.name || assessment.affectedMilestone}
        </p>
        <p>
          <strong>Recommended action: </strong>
          {assessment.recommendation}
        </p>
        <p>
          <strong>Baseline evidence: </strong>
          {assessment.evidence.map((e) => e.detail).join(" · ") ||
            "No reviewed baseline recorded."}
        </p>
        <div className="risk-findings">
          {assessment.findings.map((x) => (
            <article className={`risk-finding ${x.level}`} key={x.id}>
              <strong>{x.title}</strong>
              <span className="cell-sub">
                {x.verified ? "Verified rule" : "Needs human review"} ·{" "}
                {d.milestones.find((m) => m.id === x.milestoneId)?.name ||
                  x.milestoneId ||
                  "Feature"}{" "}
                · {x.level}
              </span>
              <p>{x.trigger}</p>
              <p>{x.action}</p>
              <ul>
                {x.evidence.map((e, i) => (
                  <li key={i}>
                    <code>{e.ref}</code> — {e.detail}
                  </li>
                ))}
              </ul>
              {x.sourceSignalId && (
                <div className="inline">
                  {!x.verified && (
                    <button
                      className="btn small"
                      disabled={!x.evidence.length}
                      onClick={() =>
                        save({
                          ...d,
                          signals: d.signals.map((s) =>
                            s.id === x.sourceSignalId
                              ? { ...s, verification: "Verified" }
                              : s,
                          ),
                        })
                      }
                    >
                      Verify impact
                    </button>
                  )}
                  <button
                    className="btn small"
                    onClick={() =>
                      save({
                        ...d,
                        signals: d.signals.map((s) =>
                          s.id === x.sourceSignalId
                            ? { ...s, resolved: true }
                            : s,
                        ),
                      })
                    }
                  >
                    Mark resolved
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
        <p className="muted">
          Sun–Thu workweek; no holiday calendar. Warning threshold{" "}
          {state.riskConfig?.deadlineDays ?? 5} working days; inactivity{" "}
          {state.riskConfig?.inactivityDays ?? 5}; buffer{" "}
          {state.riskConfig?.bufferPercent ?? 20}%. Change thresholds in
          Settings.
        </p>
      </Modal>
    </>
  );
}
export function ActionIndicator({
  f,
  prominent = false,
}: {
  f: Feature;
  prominent?: boolean;
}) {
  const { state, nav } = useApp();
  const [open, setOpen] = useState(false);
  const actions = outstandingActions(state, f);
  const critical = actions.filter((a) => a.critical || a.overdue).length;
  return (
    <>
      <button
        className={`action-indicator ${prominent ? "action-banner" : ""} ${actions.length ? "" : "no-actions"}`}
        aria-label={`Open ${f.name} actions: ${actions.length}`}
        onClick={() => setOpen(true)}
      >
        <AlertCircle size={16} />
        <strong>
          {actions.length} outstanding action{actions.length === 1 ? "" : "s"}
        </strong>
        {prominent && (
          <span>
            {critical} critical / overdue · {actions.length - critical} routine
          </span>
        )}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Outstanding actions · ${f.name}`}
        description="Deduplicated actionable work. Warnings and informational updates are excluded."
        wide
      >
        {!actions.length && <p>No outstanding actions.</p>}
        {actions.map((a) => (
          <article className="risk-finding" key={a.key}>
            <strong>{a.title}</strong>
            <span
              className={
                a.critical || a.overdue ? "critical-label" : "cell-sub"
              }
            >
              {a.overdue ? "Overdue" : a.critical ? "Critical" : "Routine"}
            </span>
            <p>{a.detail}</p>
            <button
              className="btn small"
              onClick={() => {
                setOpen(false);
                if (a.tab === "My To-Dos") nav("My To-Dos");
                else
                  nav(
                    "Features",
                    f.id,
                    a.tab === "Documents" ? "Documentation & GTM" : a.tab,
                  );
              }}
            >
              Open relevant work
            </button>
          </article>
        ))}
      </Modal>
    </>
  );
}
export function NextMilestoneControl({ f }: { f: Feature }) {
  const d = f.delivery || emptyDelivery();
  const next = nextMilestone(f);
  const save = useDelivery(f);
  const blocked = next.overdueBlocked.filter(
    (m) =>
      m.due &&
      m.due <
        new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }),
  );
  return (
    <div className="next-control">
      <Field label="Next milestone">
        <select
          aria-label="Next milestone override"
          value={
            d.milestones.some((m) => m.id === d.nextOverrideId && !m.excluded)
              ? d.nextOverrideId || ""
              : ""
          }
          onChange={(e) =>
            save(overrideMilestone(f, e.target.value || null).delivery!)
          }
        >
          <option value="">
            Automatic ·{" "}
            {d.milestones.length
              ? d.lifecycleVersion === 1
                ? "first applicable incomplete step"
                : "earliest actionable milestone"
              : "No milestone defined"}
          </option>
          {d.milestones
            .filter((m) =>
              d.lifecycleVersion === 1
                ? !m.excluded
                : milestoneActionable(f, m) || m.id === d.nextOverrideId,
            )
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {d.lifecycleVersion === 1
                  ? m.status === "Complete"
                    ? " (completed)"
                    : ""
                  : !milestoneActionable(f, m)
                    ? " (override retained)"
                    : ""}
              </option>
            ))}
        </select>
      </Field>
      <strong>
        {next.milestone?.name ||
          (d.lifecycleVersion === 1
            ? next.reason
            : d.milestones.length
              ? "No actionable milestone"
              : "No milestone defined")}
      </strong>
      <p className="muted">{next.reason}</p>
      {next.manual && (
        <button
          type="button"
          className="btn small"
          onClick={() => save(overrideMilestone(f, null).delivery!)}
        >
          Reset to Automatic
        </button>
      )}
      {blocked.map((m) => (
        <p className="critical-label" key={m.id}>
          Overdue milestone requires review: {m.name} · {dateLabel(m.due)}.
          Dependency or lifecycle prevents automatic selection.
        </p>
      ))}
    </div>
  );
}
export function DeliveryPlanEditor({ f }: { f: Feature }) {
  const d = f.delivery || emptyDelivery();
  const save = useDelivery(f);
  const [adding, setAdding] = useState(false);
  const [signal, setSignal] = useState(false);
  const evidence = (detail: string) => [
    { ref: `${f.id}/manual-review`, detail },
  ];
  return (
    <section className="panel detail-panel delivery-editor">
      <div className="section-title">
        <h2>Milestones & delivery evidence</h2>
        <DeliveryHealth f={f} />
      </div>
      <NextMilestoneControl f={f} />
      <label className="check-row">
        <input
          type="checkbox"
          checked={d.paused}
          onChange={(e) => save({ ...d, paused: e.target.checked })}
        />
        Manually pause delivery (On Hold)
      </label>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          save({
            ...d,
            assessed: true,
            evidence: evidence(String(data.get("evidence"))),
          });
        }}
      >
        <Field label="Reviewed delivery baseline">
          <input
            name="evidence"
            required
            placeholder="Record what was reviewed and supporting evidence"
            defaultValue={d.evidence.map((e) => e.detail).join(" · ")}
          />
        </Field>
        <button className="btn small">Confirm baseline review</button>
      </form>
      <div className="milestone-list">
        {d.milestones
          .filter((m) => !m.lifecycleKey)
          .map((m) => (
            <article className="risk-finding" key={m.id}>
              <div className="inline">
                <strong>{m.name}</strong>
                <DeliveryHealth f={f} scope={m.id} />
              </div>
              <p>
                Sequence {m.sequence} ·{" "}
                {m.criticalPath
                  ? "Critical path"
                  : "No confirmed critical-path impact"}{" "}
                · {m.stages.join(", ") || "All lifecycle stages"}
              </p>
              <div className="form-grid">
                <Field label={`Status · ${m.name}`}>
                  <select
                    value={m.status}
                    onChange={(e) =>
                      save({
                        ...d,
                        milestones: d.milestones.map((x) =>
                          x.id === m.id
                            ? {
                                ...x,
                                status: e.target.value as Milestone["status"],
                              }
                            : x,
                        ),
                      })
                    }
                  >
                    {["Pending", "In progress", "Complete"].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </Field>
                <Field label={`Deadline · ${m.name}`}>
                  <input
                    type="date"
                    value={m.due}
                    onChange={(e) =>
                      save({
                        ...d,
                        milestones: d.milestones.map((x) =>
                          x.id === m.id ? { ...x, due: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </Field>
              </div>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={m.criticalPath}
                  onChange={(e) =>
                    save({
                      ...d,
                      milestones: d.milestones.map((x) =>
                        x.id === m.id
                          ? { ...x, criticalPath: e.target.checked }
                          : x,
                      ),
                    })
                  }
                />
                Confirmed critical-path milestone
              </label>
              <p>
                Prerequisites:{" "}
                {m.dependencyIds
                  .map(
                    (id) =>
                      d.milestones.find((x) => x.id === id)?.name ||
                      "Missing milestone",
                  )
                  .join(", ") || "None"}{" "}
                · Linked stories: {m.storyIds.length}
              </p>
            </article>
          ))}
      </div>
      <button className="btn" onClick={() => setAdding(true)}>
        Add milestone
      </button>
      <h3>Dependencies & decisions</h3>
      {d.dependencies.map((dep) => (
        <article className="risk-finding" key={dep.id}>
          <strong>{dep.title}</strong>
          <p>
            {dep.status} · {dep.verified ? "Verified" : "Unverified"} ·{" "}
            {dep.critical ? "Critical" : "Impact not confirmed critical"}
          </p>
          <button
            className="btn small"
            onClick={() =>
              save({
                ...d,
                dependencies: d.dependencies.map((x) =>
                  x.id === dep.id
                    ? {
                        ...x,
                        status: x.status === "Open" ? "Resolved" : "Open",
                      }
                    : x,
                ),
              })
            }
          >
            {dep.status === "Open" ? "Resolve" : "Reopen"}
          </button>
        </article>
      ))}
      <button className="btn" onClick={() => setSignal(true)}>
        Record delivery signal
      </button>
      <label className="check-row">
        <input
          type="checkbox"
          checked={d.releaseCriteriaThreat}
          onChange={(e) =>
            save({ ...d, releaseCriteriaThreat: e.target.checked })
          }
        />
        Reviewed release criteria threaten delivery
      </label>
      <details>
        <summary>Reliable critical-path capacity</summary>
        <p>
          Use only reviewed estimates for the selected milestone. Leave absent
          if unknown. Buffer reserves capacity; it does not invent dates or
          estimates.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            save({
              ...d,
              capacity: {
                milestoneId: String(data.get("milestone")),
                remainingCriticalHours: Number(data.get("effort")),
                availableHours: Number(data.get("capacity")),
                verified: true,
                evidence: evidence(String(data.get("evidence"))),
              },
            });
          }}
        >
          <Field label="Capacity milestone">
            <select
              name="milestone"
              required
              defaultValue={d.capacity?.milestoneId || ""}
            >
              <option value="">Choose milestone</option>
              {d.milestones
                .filter((m) => m.status !== "Complete" && !m.excluded)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
            </select>
          </Field>
          <div className="form-grid">
            <Field label="Remaining critical-path hours">
              <input
                name="effort"
                type="number"
                min="0"
                step="0.1"
                required
                defaultValue={d.capacity?.remainingCriticalHours}
              />
            </Field>
            <Field label="Available hours before deadline">
              <input
                name="capacity"
                type="number"
                min="0"
                step="0.1"
                required
                defaultValue={d.capacity?.availableHours}
              />
            </Field>
          </div>
          <Field label="Estimate and capacity evidence">
            <input
              required
              name="evidence"
              defaultValue={d.capacity?.evidence[0]?.detail}
            />
          </Field>
          <button className="btn small">Verify capacity inputs</button>
          {d.capacity && (
            <button
              className="btn small"
              type="button"
              onClick={() => save({ ...d, capacity: undefined })}
            >
              Clear estimates
            </button>
          )}
        </form>
      </details>
      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title="Add feature milestone"
        description="Enter an actual milestone; no deadline or estimate is inferred."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const m: Milestone = {
              id: id("M"),
              name: String(data.get("name")).trim(),
              status: "Pending",
              due: String(data.get("due")),
              sequence: Number(data.get("sequence")),
              stages: data.get("stage")
                ? [String(data.get("stage")) as Feature["stage"]]
                : [],
              dependencyIds: data.getAll("deps").map(String),
              storyIds: data.getAll("stories").map(String),
              criticalPath: data.has("critical"),
              evidence: evidence(String(data.get("evidence"))),
            };
            save({ ...d, milestones: [...d.milestones, m] });
            setAdding(false);
          }}
        >
          <Field label="Milestone name">
            <input required name="name" />
          </Field>
          <div className="form-grid">
            <Field label="Deadline (optional)">
              <input type="date" name="due" />
            </Field>
            <Field label="Sequence">
              <input
                type="number"
                min="0"
                name="sequence"
                required
                defaultValue={d.milestones.length + 1}
              />
            </Field>
          </div>
          <Field label="Actionable lifecycle">
            <select name="stage">
              <option value="">Any stage</option>
              {STAGES.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
          <Field label="Prerequisite milestones (optional; multiple)">
            <select multiple name="deps">
              {d.milestones.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Linked stories (optional; multiple)">
            <select multiple name="stories">
              {f.stories.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </Field>
          <label className="check-row">
            <input type="checkbox" name="critical" />
            Confirmed critical-path impact
          </label>
          <Field label="Supporting evidence">
            <input required name="evidence" />
          </Field>
          <button className="btn primary">Save milestone</button>
        </form>
      </Modal>
      <Modal
        open={signal}
        onClose={() => setSignal(false)}
        title="Record delivery signal"
        description="Unverified and AI-inferred signals cannot change delivery health until reviewed."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const s: RiskSignal = {
              actionKey: String(data.get("actionKey")) || undefined,
              id: id("SIG"),
              title: String(data.get("title")),
              kind: String(data.get("kind")) as RiskSignal["kind"],
              impact: String(data.get("impact")) as RiskSignal["impact"],
              critical: data.has("critical"),
              verification: data.has("verified") ? "Verified" : "Needs review",
              resolved: false,
              milestoneId: String(data.get("milestone")),
              storyId: String(data.get("story")) || undefined,
              evidence: evidence(String(data.get("evidence"))),
              action: String(data.get("action")),
            };
            save({ ...d, signals: [...d.signals, s] });
            setSignal(false);
          }}
        >
          <Field label="Signal">
            <input required name="title" />
          </Field>
          <Field label="Shared action ID (optional, deduplicates the same action across sources)">
            <input name="actionKey" />
          </Field>
          <Field label="Kind">
            <select name="kind">
              <option value="blocker">Blocker / dependency</option>
              <option value="decision">Unresolved decision</option>
              <option value="scope">Scope increase</option>
              <option value="release">Release criteria</option>
            </select>
          </Field>
          <Field label="Impact">
            <select name="impact">
              <option value="warning">Warning only</option>
              <option value="threat">Delivery threatened</option>
              <option value="blocker">Prevents progress</option>
            </select>
          </Field>
          <Field label="Affected milestone">
            <select name="milestone">
              <option value="">Feature / release</option>
              {d.milestones.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Affected story (optional)">
            <select name="story">
              <option value="">None</option>
              {f.stories.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Evidence reference / details">
            <input required name="evidence" />
          </Field>
          <Field label="Recommended action">
            <input required name="action" />
          </Field>
          <label className="check-row">
            <input type="checkbox" name="critical" />
            Confirmed critical-path impact
          </label>
          <label className="check-row">
            <input type="checkbox" name="verified" />
            Human-reviewed evidence and impact
          </label>
          <button className="btn primary">Save signal</button>
        </form>
      </Modal>
    </section>
  );
}
export function RiskSettings() {
  const { state, update, notify } = useApp();
  const c = state.riskConfig || DEFAULT_RISK_CONFIG;
  return (
    <section className="panel detail-panel">
      <h2>Delivery risk thresholds</h2>
      <p>
        Working days currently mean Sunday–Thursday (Africa/Cairo calendar
        dates). Friday and Saturday are excluded; public holidays are not
        excluded because no holiday calendar is configured. The domain accepts a
        workday array for a future workweek setting.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          try {
            const config = validateConfig({
              ...c,
              deadlineDays: Number(d.get("deadline")),
              inactivityDays: Number(d.get("inactivity")),
              bufferPercent: Number(d.get("buffer")),
            });
            update((s) => ({ ...s, riskConfig: config }));
            notify("Risk thresholds saved; assessments recalculated.");
          } catch (error) {
            notify((error as Error).message);
          }
        }}
      >
        <Field label="Deadline warning · working days">
          <input
            name="deadline"
            required
            type="number"
            min="1"
            max="60"
            defaultValue={c.deadlineDays}
          />
        </Field>
        <Field label="Inactivity · working days">
          <input
            name="inactivity"
            required
            type="number"
            min="1"
            max="60"
            defaultValue={c.inactivityDays}
          />
        </Field>
        <Field label="Reserved schedule buffer · percent">
          <input
            name="buffer"
            required
            type="number"
            min="0"
            max="100"
            defaultValue={c.bufferPercent}
          />
        </Field>
        <button className="btn">Save risk thresholds</button>
      </form>
    </section>
  );
}
