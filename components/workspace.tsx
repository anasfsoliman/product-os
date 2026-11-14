"use client";
import { LifecycleChecklist } from "./lifecycle-checklist";
import {
  ActionIndicator,
  DeliveryHealth,
  DeliveryPlanEditor,
  NextMilestoneControl,
} from "./delivery-ui";
import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Plus,
  Check,
  CheckCircle2,
  ChevronRight,
  CalendarDays,
  Flag,
  GitBranch,
  Layers3,
  FileText,
  Sparkles,
  Send,
  Download,
  History,
  AlertTriangle,
  Link2,
  ShieldCheck,
  Play,
  RefreshCw,
  PenLine,
  MessageSquare,
} from "lucide-react";
import {
  STAGES,
  HEALTH,
  answerInterview,
  nextQuestion,
  draftPRD,
  revise,
  approvePrd,
  transition,
  generateStories,
  id,
  now,
  progress,
  attention,
  type Feature,
  type Requirement,
  type Stage,
  type Health,
  type InterviewKey,
} from "@/lib/domain";
import {
  useApp,
  SectionTitle,
  HealthBadge,
  StageBadge,
  Progress,
  Badge,
  Modal,
  Field,
  Empty,
  Sources,
  dateLabel,
  download,
  Markdown,
  MockLabel,
} from "./shared";
import { Documents, ActivityList } from "./pages";
const TABS = [
  "Overview",
  "Discovery",
  "PRD",
  "Design",
  "Engineering",
  "QA",
  "Release",
  "Documentation & GTM",
  "Decisions",
  "Activity",
];
export function FeatureWorkspace({ feature: f }: { feature: Feature }) {
  const { state, update, nav, route, notify } = useApp();
  const tab = TABS.includes(route.tab || "") ? route.tab! : "Overview";
  const [stageOpen, setStageOpen] = useState(false);
  const [edit, setEdit] = useState(false);
  const save = (newFeature: Feature, title: string, detail?: string) =>
    update((s) => ({
      ...s,
      features: s.features.map((x) =>
        x.id === f.id ? { ...newFeature, updatedAt: now() } : x,
      ),
      activity: [
        {
          id: id("ACT"),
          featureId: f.id,
          title,
          detail: detail || title,
          date: now(),
          source: "Product OS",
        },
        ...s.activity,
      ],
    }));
  return (
    <>
      <div className="feature-back">
        <button className="text-btn" onClick={() => nav("Features")}>
          <ArrowLeft size={14} />
          All features
        </button>
        <span>{f.id}</span>
        <span>·</span>
        <span>Synthetic workspace record</span>
      </div>
      <div className="feature-heading">
        <div className="feature-heading-icon">
          <Layers3 size={28} />
        </div>
        <div>
          <div className="eyebrow">{f.squad.toUpperCase()}</div>
          <h1>{f.name}</h1>
          <p>{f.description}</p>
        </div>
        <button className="btn" onClick={() => setEdit(true)}>
          <PenLine size={14} />
          Edit details
        </button>
      </div>
      <div className="feature-meta">
        <button
          className="stage-control"
          aria-label={`Change stage, currently ${f.stage}`}
          onClick={() => setStageOpen(true)}
        >
          <StageBadge stage={f.stage} />
          <ChevronRight size={13} />
        </button>
        <DeliveryHealth f={f} />
        <span className="meta-divider" />
        <span className="owner-dot">Y</span>
        <span>{f.owner}</span>
        <span className="meta-divider" />
        <Flag size={13} />
        <span>{f.priority} priority</span>
        <span className="meta-divider" />
        <CalendarDays size={14} />
        <span>
          {f.target ? `Target ${dateLabel(f.target)}` : "No target date"}
        </span>
      </div>
      <ActionIndicator f={f} prominent />
      <div className="tabs feature-tabs">
        {TABS.map((t) => (
          <button
            key={t}
            className={t === tab ? "active" : ""}
            onClick={() => nav("Features", f.id, t)}
          >
            {t}
            {t === "PRD" && f.draft.status === "Draft" && f.draft.text && (
              <i className="tab-dot" />
            )}
          </button>
        ))}
      </div>
      {!!f.sourceActions?.length && <section className="panel detail-panel">
        <h3>Required actions from source checks</h3>
        {f.sourceActions.map(a=><label key={a.id} style={{display:"block"}}>
          <input type="checkbox" checked={a.done} onChange={()=>save({...f,sourceActions:f.sourceActions!.map(x=>x.id===a.id?{...x,done:!x.done}:x)}, "Source action updated")}/>
          <span style={{textDecoration:a.done?"line-through":undefined}}>{a.text}</span>
          {/^https?:\/\//.test(a.url)&&<a href={a.url} target="_blank" rel="noreferrer"> Source</a>}
        </label>)}
      </section>}
      {tab === "Overview" && <LifecycleChecklist f={f} save={save} />}
      {tab === "Overview" ? (
        <div className="workspace-overview">
          <div>
            <section className="panel detail-panel">
              <SectionTitle title="The context" />
              <div className="prose">
                <h4>Problem we’re solving</h4>
                <p>
                  {f.interview.answers.problem ||
                    f.description ||
                    "Not yet defined. Start discovery to clarify the problem."}
                </p>
                <h4>Intended outcome</h4>
                <p>
                  {f.interview.answers.outcome ||
                    "Unknown — clarify during discovery."}
                </p>
                <h4>Latest meaningful update</h4>
                <p>{f.update}</p>
                <small className="muted">
                  Updated {dateLabel(f.updatedAt)}
                </small>
              </div>
              <Sources sources={f.sources} />
            </section>
            <section className="panel detail-panel">
              <SectionTitle
                title="Delivery progress"
                subtitle="Calculated from recorded engineering story status."
                action={
                  <button
                    className="text-btn"
                    onClick={() => nav("Features", f.id, "Engineering")}
                  >
                    View stories <ArrowUpRight size={14} />
                  </button>
                }
              />
              <div className="big-progress">
                <strong>
                  {progress(f).done}
                  <span> / {progress(f).total}</span>
                </strong>
                <span>engineering stories complete</span>
              </div>
              <Progress feature={f} />
              <div className="delivery-summaries">
                <div>
                  <small>Design</small>
                  <strong>
                    {
                      f.stories.filter(
                        (s) => s.kind === "Design" && s.status === "Done",
                      ).length
                    }{" "}
                    / {f.stories.filter((s) => s.kind === "Design").length}{" "}
                    complete
                  </strong>
                </div>
                <div>
                  <small>Quality assurance</small>
                  <strong>
                    {f.qa.filter((q) => q.status === "Passed").length} /{" "}
                    {f.qa.length} passed
                  </strong>
                </div>
                <div>
                  <small>Product requirements</small>
                  <strong>
                    {f.approved
                      ? `v${f.approved.version} approved`
                      : "Awaiting approval"}
                  </strong>
                </div>
              </div>
            </section>
            <section className="panel">
              <SectionTitle title="Recent activity" />
              <ActivityList featureId={f.id} limit={3} />
            </section>
          </div>
          <aside>
            <section className="panel detail-panel">
              <SectionTitle title="Next milestone" />
              <span className="milestone-icon">
                <Flag size={20} />
              </span>
              <NextMilestoneControl f={f} />
              <p className="muted">Target release: {dateLabel(f.target)}</p>
              <button
                className="btn full"
                onClick={() => nav("Features", f.id, "Release")}
              >
                Open release plan <ArrowRight size={14} />
              </button>
            </section>
            <section className="panel detail-panel">
              <SectionTitle title="Outstanding actions" />
              <ActionIndicator f={f} />
              <button className="text-btn" onClick={() => nav("My To-Dos")}>
                Review my to-dos <ArrowRight size={13} />
              </button>
            </section>
            <section className="panel detail-panel">
              <SectionTitle title="Dependencies" />
              {f.dependencies.length ? (
                f.dependencies.map((d) => (
                  <div className="dependency" key={d}>
                    <Link2 size={15} />
                    {d}
                  </div>
                ))
              ) : (
                <p className="muted">
                  No dependencies recorded. This does not establish that none
                  exist.
                </p>
              )}
            </section>
          </aside>
        </div>
      ) : tab === "Discovery" ? (
        <Discovery f={f} save={save} />
      ) : tab === "PRD" ? (
        <PRDEditor key={f.id} f={f} save={save} />
      ) : tab === "Design" || tab === "Engineering" ? (
        <Stories f={f} kind={tab} save={save} />
      ) : tab === "QA" ? (
        <QAView f={f} save={save} />
      ) : tab === "Release" ? (
        <Release f={f} save={save} />
      ) : tab === "Documentation & GTM" ? (
        <Documents featureId={f.id} />
      ) : tab === "Decisions" ? (
        <Decisions f={f} save={save} />
      ) : (
        <section className="panel">
          <SectionTitle
            title="Feature activity"
            subtitle="Local decisions, edits and approvals, alongside synthetic source updates."
          />
          <ActivityList featureId={f.id} />
        </section>
      )}
      <Modal
        open={stageOpen}
        onClose={() => setStageOpen(false)}
        title="Change lifecycle stage"
        description="Stage and delivery health are independent. Every transition is recorded."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            try {
              const stage = String(data.get("stage")) as Stage;
              const changed = transition(f, stage, String(data.get("reason")));
              save(
                changed,
                `Lifecycle: ${f.stage} → ${stage}`,
                String(data.get("reason")),
              );
              setStageOpen(false);
              notify("Lifecycle updated. Delivery health was preserved.");
            } catch (error) {
              notify((error as Error).message);
            }
          }}
        >
          <Field label="Lifecycle stage">
            <select name="stage" defaultValue={f.stage}>
              {STAGES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field label="Reason for transition">
            <textarea
              name="reason"
              rows={3}
              required
              placeholder="What has changed or been completed?"
            />
          </Field>
          <div className="info-box">
            Transitions are manual in this prototype. Completing GTM requires
            closing outstanding launch work.
          </div>
          <div className="modal-actions">
            <button className="btn primary">Record transition</button>
          </div>
        </form>
      </Modal>
      <Modal
        open={edit}
        onClose={() => setEdit(false)}
        title="Feature details"
        description="Update the local feature record without changing approved requirements."
        wide
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            save(
              {
                ...f,
                name: String(d.get("name")),
                description: String(d.get("description")),
                owner: String(d.get("owner")),
                squad: String(d.get("squad")),
                priority: String(d.get("priority")) as Feature["priority"],
                target: String(d.get("target")),
                dependencies: String(d.get("dependencies"))
                  .split("\n")
                  .filter(Boolean),
              },
              "Feature details updated",
            );
            setEdit(false);
            notify("Feature details saved.");
          }}
        >
          <Field label="Feature name">
            <input name="name" required defaultValue={f.name} />
          </Field>
          <Field label="Description">
            <textarea
              name="description"
              defaultValue={f.description}
              rows={2}
            />
          </Field>
          <div className="form-grid">
            <Field label="Owner">
              <input name="owner" required defaultValue={f.owner} />
            </Field>
            <Field label="Squad">
              <input name="squad" required defaultValue={f.squad} />
            </Field>
            <div>
              <p>Delivery health is calculated from evidence.</p>
              <DeliveryHealth f={f} />
            </div>
            <Field label="Priority">
              <select name="priority" defaultValue={f.priority}>
                <option>High</option>
                <option>Medium</option>
                <option>Low</option>
              </select>
            </Field>
            <Field label="Target release date">
              <input name="target" type="date" defaultValue={f.target} />
            </Field>
            <NextMilestoneControl f={f} />
          </div>
          <Field label="Dependencies · one per line">
            <textarea
              name="dependencies"
              rows={2}
              defaultValue={f.dependencies.join("\n")}
            />
          </Field>
          <div className="modal-actions">
            <button className="btn primary">Save details</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

type FeatureProps = {
  f: Feature;
  save: (f: Feature, title: string, detail?: string) => void;
};
function Discovery({ f, save }: FeatureProps) {
  const { nav, notify, update } = useApp();
  const [answer, setAnswer] = useState("");
  const [scopeOpen, setScopeOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const q = nextQuestion(f.interview);
  const count = Object.values(f.interview.answers).filter(Boolean).length;
  return (
    <div className="discovery-layout">
      <section className="panel interview">
        <div className="interview-header">
          <div className="ai-icon">
            <Sparkles size={20} />
          </div>
          <div>
            <h2>Build a better brief.</h2>
            <p>One focused question. A clear next step.</p>
          </div>
          <MockLabel />
        </div>
        <div className="interview-content">
          <div className="interview-greeting">
            <p>Let’s understand the problem before deciding what to build.</p>
            <p className="muted">
              I’ll use what you’ve already confirmed, keep unknowns visible and
              help turn the agreed scope into a PRD.
            </p>
          </div>
          {f.interview.history.map((m, i) => (
            <div className="interview-turn" key={i}>
              <div className="assistant-question">
                <Sparkles size={15} />
                <p>{m.question}</p>
              </div>
              <div className="user-answer">
                <span>You</span>
                <p>{m.answer}</p>
              </div>
            </div>
          ))}
          {q ? (
            <div className="current-question">
              <span className="caption">NEXT CLARIFICATION</span>
              <h3>{q.question}</h3>
              <p>{q.hint}</p>
              <span className="muted">
                Your answer is saved so you can leave and resume later.
              </span>
            </div>
          ) : (
            <div className="ready-scope">
              <CheckCircle2 size={25} />
              <h3>
                {f.interview.confirmed
                  ? "Scope confirmed"
                  : "Ready for your scope review"}
              </h3>
              <p>
                {f.interview.confirmed
                  ? "The confirmed answers are recorded. Your PRD draft is available for review."
                  : "The prototype’s required clarification fields are filled. Review the answers and explicitly confirm scope to generate a draft."}
              </p>
              <button
                className="btn primary"
                onClick={() =>
                  f.interview.confirmed
                    ? nav("Features", f.id, "PRD")
                    : setScopeOpen(true)
                }
              >
                {f.interview.confirmed
                  ? "Open PRD"
                  : "Review and confirm scope"}
                <ArrowRight size={15} />
              </button>
            </div>
          )}
        </div>
        {q && (
          <form
            className="interview-composer"
            onSubmit={(e) => {
              e.preventDefault();
              try {
                save(
                  answerInterview(f, answer),
                  "Discovery answer recorded",
                  q.question,
                );
                setAnswer("");
                notify("Answer saved.");
              } catch (err) {
                notify((err as Error).message);
              }
            }}
          >
            <textarea
              aria-label="Interview answer"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              rows={3}
              placeholder="Describe what you know. Unresolved decisions can wait."
            />
            <div>
              <span>Simulated interview · no live model</span>
              <button className="btn primary" disabled={!answer.trim()}>
                Save answer <ArrowRight size={14} />
              </button>
            </div>
          </form>
        )}
      </section>
      <aside>
        <section className="panel detail-panel">
          <SectionTitle
            title="Discovery brief"
            action={
              <button
                className="icon-btn"
                aria-label="Edit interview answers"
                onClick={() => setEditing(true)}
              >
                <PenLine size={15} />
              </button>
            }
          />
          <div className="brief-progress">
            <span>{count} of 5 areas clarified</span>
            <div className="progress-track">
              <div style={{ width: `${(count / 5) * 100}%` }} />
            </div>
          </div>
          {(
            [
              "problem",
              "users",
              "outcome",
              "scope",
              "exclusions",
            ] as InterviewKey[]
          ).map((k) => (
            <div className="brief-answer" key={k}>
              <h4>
                {k === "users"
                  ? "Affected users"
                  : k === "exclusions"
                    ? "Out of scope"
                    : k}
              </h4>
              <p>{f.interview.answers[k] || "Unknown — not yet confirmed"}</p>
              <span
                className={
                  f.interview.answers[k] ? "confirmed-text" : "unknown-text"
                }
              >
                {f.interview.answers[k] ? "Recorded answer" : "Open question"}
              </span>
            </div>
          ))}
        </section>
        <section className="panel detail-panel">
          <SectionTitle title="Source evidence" />
          <Sources sources={f.sources} />
          {!f.sources.length && (
            <p className="muted">
              No external evidence linked. Interview answers are the current
              source.
            </p>
          )}
          <div className="info-box">
            No live sources checked. Existing functionality and conflicting
            evidence require future connected research.
          </div>
        </section>
      </aside>
      <Modal
        open={scopeOpen}
        onClose={() => setScopeOpen(false)}
        title="Confirm scope and draft PRD"
        description="Scope confirmation creates a draft for review. It does not approve requirements or publish anything."
        wide
      >
        {Object.entries(f.interview.answers).map(([k, v]) => (
          <div className="scope-review" key={k}>
            <h4>{k}</h4>
            <p>{v}</p>
          </div>
        ))}
        <div className="info-box">
          Remaining non-blocking unknowns: KPI targets, detailed implementation,
          estimates and live availability. If any could change the intended
          scope, return to discovery before confirming.
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={() => setScopeOpen(false)}>
            Keep reviewing
          </button>
          <button
            className="btn primary"
            onClick={() => {
              try {
                const confirmed = {
                  ...f,
                  interview: { ...f.interview, confirmed: true },
                };
                const draft = draftPRD(confirmed);
                save(
                  {
                    ...revise(confirmed, draft.text, draft.requirements),
                    draft,
                  },
                  "Scope confirmed; PRD drafted",
                  "Explicit confirmation triggered a simulated PRD draft.",
                );
                if (f.approved)
                  update((s) => ({
                    ...s,
                    documents: s.documents.map((d) =>
                      d.featureId === f.id ? { ...d, review: true } : d,
                    ),
                  }));
                setScopeOpen(false);
                nav("Features", f.id, "PRD");
                notify(
                  "Scope confirmed. PRD automatically drafted for review.",
                );
              } catch (err) {
                notify((err as Error).message);
              }
            }}
          >
            <Check size={15} />
            Confirm scope & draft PRD
          </button>
        </div>
      </Modal>
      <Modal
        open={editing}
        onClose={() => setEditing(false)}
        title="Revise discovery answers"
        description="Changing confirmed answers requires renewed scope confirmation. Your approved PRD remains active."
        wide
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const answers = Object.fromEntries(
              (
                [
                  "problem",
                  "users",
                  "outcome",
                  "scope",
                  "exclusions",
                ] as InterviewKey[]
              ).map((k) => [k, String(data.get(k)).trim()]),
            ) as Feature["interview"]["answers"];
            save(
              {
                ...f,
                interview: { ...f.interview, answers, confirmed: false },
              },
              "Discovery answers revised",
              "Scope confirmation reset; approved PRD preserved.",
            );
            setEditing(false);
            notify(
              "Answers updated. Review scope again before drafting a new PRD.",
            );
          }}
        >
          {(
            [
              "problem",
              "users",
              "outcome",
              "scope",
              "exclusions",
            ] as InterviewKey[]
          ).map((k) => (
            <Field key={k} label={k}>
              <textarea
                name={k}
                defaultValue={f.interview.answers[k] || ""}
                rows={2}
              />
            </Field>
          ))}
          <div className="modal-actions">
            <button className="btn primary">Save revised answers</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function PRDEditor({ f, save }: FeatureProps) {
  const { update, nav, notify } = useApp();
  const [text, setText] = useState(f.draft.text);
  const [reqs, setReqs] = useState<Requirement[]>(
    structuredClone(f.draft.requirements),
  );
  const [mode, setMode] = useState("Edit draft");
  const [approval, setApproval] = useState(false);
  const [history, setHistory] = useState<number | null>(null);
  const dirty =
    text !== f.draft.text ||
    JSON.stringify(reqs) !== JSON.stringify(f.draft.requirements);
  const saveDraft = () => {
    const changed = revise(f, text, reqs);
    setText(changed.draft.text);
    save(
      changed,
      "PRD revision saved",
      f.approved
        ? `Proposed v${changed.draft.version}; approved v${f.approved.version} remains active.`
        : "Draft updated.",
    );
    if (f.approved)
      update((s) => ({
        ...s,
        documents: s.documents.map((d) =>
          d.featureId === f.id ? { ...d, review: true } : d,
        ),
      }));
    notify(
      f.approved
        ? "Revision saved. Linked artifacts flagged; approved scope remains active."
        : "PRD draft saved.",
    );
  };
  const approvedText = history
    ? f.versions.find((v) => v.version === history)?.text
    : f.approved?.text;
  if (!f.draft.text)
    return (
      <Empty
        title="Start with the problem"
        text="Use the discovery interview to clarify the scope and automatically prepare a PRD draft."
        action={
          <button
            className="btn primary"
            onClick={() => nav("Features", f.id, "Discovery")}
          >
            <Sparkles size={15} />
            Build PRD with AI
          </button>
        }
      />
    );
  return (
    <>
      <div className="prd-status">
        <div>
          <FileText size={18} />
          <strong>Product requirements</strong>
          <Badge tone={f.draft.status === "Approved" ? "green" : "amber"}>
            {f.draft.status} v{f.draft.version}
          </Badge>
          {f.approved && (
            <span className="muted">
              Active scope: approved v{f.approved.version}
            </span>
          )}
        </div>
        <div className="inline">
          <button
            className="btn small"
            onClick={() =>
              download(
                f.name + " PRD",
                mode === "Approved version" ? approvedText || text : text,
              )
            }
          >
            <Download size={14} />
            Export Markdown
          </button>
          <button className="btn small" onClick={saveDraft} disabled={!dirty}>
            Save revision
          </button>
          <button
            className="btn primary small"
            disabled={dirty || f.draft.status === "Approved"}
            onClick={() => setApproval(true)}
          >
            Approve PRD
          </button>
        </div>
      </div>
      {f.approved && f.draft.status === "Draft" && (
        <div className="revision-banner">
          <ShieldCheck size={18} />
          <span>
            Approved v{f.approved.version} remains active. This proposed
            revision has not replaced it. Linked stories, QA and documents need
            review.
          </span>
        </div>
      )}
      <div className="prd-layout">
        <section className="panel prd-main">
          <div className="toolbar">
            <div className="segmented">
              {["Edit draft", "Preview", "Approved version"].map((x) => (
                <button
                  key={x}
                  disabled={x === "Approved version" && !f.approved}
                  className={mode === x ? "active" : ""}
                  onClick={() => setMode(x)}
                >
                  {x}
                </button>
              ))}
            </div>
            <span className="muted">
              {dirty ? "Unsaved changes" : "Saved locally"}
            </span>
          </div>
          {mode === "Edit draft" ? (
            <textarea
              className="prd-editor"
              aria-label="PRD content"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          ) : (
            <Markdown
              text={
                mode === "Approved version"
                  ? approvedText || "No approved version"
                  : text
              }
            />
          )}
        </section>
        <aside>
          <section className="panel detail-panel">
            <SectionTitle
              title="Requirement registry"
              subtitle="Stable IDs connect scope to delivery."
            />
            {(mode === "Approved version"
              ? history
                ? f.versions.find((v) => v.version === history)?.requirements ||
                  []
                : f.approved?.requirements || []
              : reqs
            ).map((r, i) => (
              <div className="requirement-card" key={r.id}>
                <code>{r.id}</code>
                <textarea
                  aria-label={`Requirement ${r.id}`}
                  rows={3}
                  readOnly={mode === "Approved version"}
                  value={r.text}
                  onChange={(e) =>
                    setReqs((rs) =>
                      rs.map((x, j) =>
                        j === i ? { ...x, text: e.target.value } : x,
                      ),
                    )
                  }
                />
                <select
                  aria-label={`Status ${r.id}`}
                  value={r.status}
                  disabled={mode === "Approved version"}
                  onChange={(e) =>
                    setReqs((rs) =>
                      rs.map((x, j) =>
                        j === i
                          ? {
                              ...x,
                              status: e.target.value as Requirement["status"],
                            }
                          : x,
                      ),
                    )
                  }
                >
                  {[
                    "Confirmed",
                    "Proposed",
                    "Assumption",
                    "Open question",
                    "Deprecated",
                  ].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
                <div className="requirement-links">
                  <button onClick={() => nav("Features", f.id, "Engineering")}>
                    {
                      f.stories.filter((s) => s.requirementIds.includes(r.id))
                        .length
                    }{" "}
                    stories
                  </button>
                  <button onClick={() => nav("Features", f.id, "QA")}>
                    {f.qa.filter((q) => q.requirementIds.includes(r.id)).length}{" "}
                    QA cases
                  </button>
                </div>
              </div>
            ))}
            <button
              className="btn full"
              disabled={mode === "Approved version"}
              onClick={() =>
                setReqs((rs) => [
                  ...rs,
                  {
                    id: `${f.id}-R${String(rs.length + 1).padStart(2, "0")}`,
                    text: "",
                    status: "Proposed",
                  },
                ])
              }
            >
              <Plus size={14} />
              Add requirement
            </button>
            <p className="micro-note">
              The registry is authoritative for traceability and generated
              stories. Keep narrative requirements aligned when editing.
            </p>
          </section>
          <section className="panel detail-panel">
            <SectionTitle title="Approval history" />
            {f.versions.length ? (
              f.versions.map((v) => (
                <button
                  className="history-item"
                  key={v.version}
                  onClick={() => {
                    setMode("Approved version");
                    setHistory(v.version);
                  }}
                >
                  <History size={14} />
                  <span>
                    Approved v{v.version}
                    <small>{dateLabel(v.date)}</small>
                  </span>
                  <ArrowUpRight size={13} />
                </button>
              ))
            ) : (
              <p className="muted">No approved versions yet.</p>
            )}
          </section>
        </aside>
      </div>
      <Modal
        open={approval}
        onClose={() => setApproval(false)}
        title={`Approve PRD v${f.draft.version}?`}
        description="This makes the draft the active product scope. Affected artifacts remain flagged until reviewed."
      >
        <p>
          {f.draft.requirements.filter((r) => r.status === "Confirmed").length}{" "}
          confirmed requirements will be active. Proposed requirements and
          assumptions retain their labels.
        </p>
        <div className="info-box">
          Approval is your product decision. The simulated draft has not been
          validated by a live model or against implementation.
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={() => setApproval(false)}>
            Keep reviewing
          </button>
          <button
            className="btn primary"
            onClick={() => {
              try {
                const next = approvePrd(f);
                save(
                  next,
                  `PRD v${next.approved!.version} approved`,
                  "Explicit approval recorded; prior versions retained.",
                );
                setApproval(false);
                notify(
                  "PRD approved. Previous approved versions remain in history.",
                );
              } catch (err) {
                notify((err as Error).message);
              }
            }}
          >
            <Check size={15} />
            Approve this version
          </button>
        </div>
      </Modal>
    </>
  );
}

function Stories({
  f,
  kind,
  save,
}: FeatureProps & { kind: "Design" | "Engineering" }) {
  const { notify, nav } = useApp();
  const [selected, setSelected] = useState<string | null>(null);
  const stories = f.stories.filter((s) => s.kind === kind);
  const story = f.stories.find((s) => s.id === selected);
  return (
    <>
      <SectionTitle
        title={`${kind} stories`}
        subtitle="Local story drafts with requirement traceability. GitHub is not connected."
        action={
          <button
            className="btn primary"
            disabled={!f.approved}
            onClick={() => {
              try {
                const additions = generateStories(f);
                save(
                  { ...f, stories: [...f.stories, ...additions] },
                  "Simulated stories generated",
                  `${additions.length} drafts linked to approved requirements.`,
                );
                notify(
                  additions.length
                    ? `${additions.length} story drafts added for review.`
                    : "Stories already exist for these requirement IDs.",
                );
              } catch (err) {
                notify((err as Error).message);
              }
            }}
          >
            <Sparkles size={15} />
            Generate story drafts
          </button>
        }
      />
      {!f.approved && (
        <div className="info-box">
          Approve the PRD before generating story drafts.
        </div>
      )}
      <div className="panel story-table">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Story</th>
                <th>Status</th>
                <th>Delivery risk</th>
                <th>Assignee</th>
                <th>Requirements</th>
                <th>Review</th>
              </tr>
            </thead>
            <tbody>
              {stories.map((s) => (
                <tr key={s.id}>
                  <td>
                    <button
                      className="story-link"
                      onClick={() => setSelected(s.id)}
                    >
                      <code>{s.id}</code>
                      <strong>{s.title}</strong>
                    </button>
                  </td>
                  <td>
                    <Badge
                      tone={
                        s.status === "Done"
                          ? "green"
                          : s.status === "Blocked"
                            ? "red"
                            : "neutral"
                      }
                    >
                      {s.status}
                    </Badge>
                  </td>
                  <td>
                    <DeliveryHealth f={f} scope={s.id} />
                  </td>
                  <td>
                    <span className="assignee-avatar">
                      {s.assignee.slice(0, 1)}
                    </span>
                    {s.assignee}
                  </td>
                  <td>
                    <button
                      className="requirement-ref"
                      onClick={() => nav("Features", f.id, "PRD")}
                    >
                      {s.requirementIds.join(", ")}
                    </button>
                  </td>
                  <td>
                    {s.review ? (
                      <Badge tone="amber">Review needed</Badge>
                    ) : (
                      <span className="muted">Reviewed</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!stories.length && (
          <Empty
            title={`No ${kind.toLowerCase()} stories yet`}
            text="Generate drafts from an approved PRD to establish traceability."
          />
        )}
      </div>
      <div className="info-box">
        PR references and design artifacts are not connected. Local status
        changes simulate metadata updates; nothing is written to GitHub.
      </div>
      <Modal
        open={!!story}
        onClose={() => setSelected(null)}
        title={story?.id || "Story"}
        description="Review and edit the local story draft before any future publishing."
        wide
      >
        {story && (
          <form
            key={story.id}
            onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              save(
                {
                  ...f,
                  stories: f.stories.map((s) =>
                    s.id === story.id
                      ? {
                          ...s,
                          title: String(d.get("title")),
                          description: String(d.get("description")),
                          ac: String(d.get("ac")),
                          status: String(d.get("status")) as typeof s.status,
                          assignee: String(d.get("assignee")),
                          review: !d.get("reviewed"),
                        }
                      : s,
                  ),
                },
                "Story draft updated",
                story.id,
              );
              setSelected(null);
              notify("Local story saved.");
            }}
          >
            <Field label="Title">
              <input required name="title" defaultValue={story.title} />
            </Field>
            <Field label="Context & requirements">
              <textarea
                name="description"
                rows={3}
                defaultValue={story.description}
              />
            </Field>
            <Field label="Acceptance criteria">
              <textarea
                className="mono-input"
                name="ac"
                rows={8}
                defaultValue={story.ac}
              />
            </Field>
            <div className="form-grid">
              <Field label="Status">
                <select name="status" defaultValue={story.status}>
                  {["To do", "In progress", "Blocked", "Done"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </Field>
              <Field label="Assignee">
                <input name="assignee" required defaultValue={story.assignee} />
              </Field>
            </div>
            <p className="muted">
              Linked requirements: {story.requirementIds.join(", ")}
            </p>
            <label className="check-label">
              <input
                type="checkbox"
                name="reviewed"
                defaultChecked={!story.review}
              />
              I have reviewed this story against the active requirements.
            </label>
            <div className="modal-actions">
              <button
                className="btn"
                type="button"
                onClick={() =>
                  download(
                    story.title,
                    `# ${story.title}\n\n## Context\n${story.description}\n\n## Acceptance Criteria\n${story.ac}`,
                  )
                }
              >
                <Download size={14} />
                Export Markdown
              </button>
              <button className="btn primary">Save story</button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
function QAView({ f, save }: FeatureProps) {
  const { notify } = useApp();
  const [add, setAdd] = useState(false);
  return (
    <>
      <SectionTitle
        title="Quality assurance"
        subtitle="Track verification against requirements and keep blockers visible."
        action={
          <button className="btn" onClick={() => setAdd(true)}>
            <Plus size={15} />
            Add test case
          </button>
        }
      />
      <div className="qa-summary">
        <div>
          <strong>{f.qa.filter((q) => q.status === "Passed").length}</strong>
          <span>Passed</span>
        </div>
        <div>
          <strong>{f.qa.filter((q) => q.status === "Failed").length}</strong>
          <span>Blocking failures</span>
        </div>
        <div>
          <strong>{f.qa.filter((q) => q.status === "Not run").length}</strong>
          <span>Not run</span>
        </div>
        <div>
          <strong>{f.qa.filter((q) => q.review).length}</strong>
          <span>Need scope review</span>
        </div>
      </div>
      <section className="panel">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Test case</th>
                <th>Requirement</th>
                <th>Result</th>
                <th>Scope review</th>
              </tr>
            </thead>
            <tbody>
              {f.qa.map((q) => (
                <tr key={q.id}>
                  <td>
                    <code>{q.id}</code>
                    <strong className="block">{q.title}</strong>
                  </td>
                  <td>
                    <code>{q.requirementIds.join(", ") || "Unlinked"}</code>
                  </td>
                  <td>
                    <select
                      aria-label={`QA status ${q.id}`}
                      value={q.status}
                      onChange={(e) => {
                        save(
                          {
                            ...f,
                            qa: f.qa.map((x) =>
                              x.id === q.id
                                ? {
                                    ...x,
                                    status: e.target.value as typeof x.status,
                                  }
                                : x,
                            ),
                          },
                          "QA result updated",
                          `${q.id}: ${e.target.value}`,
                        );
                        notify("QA result recorded.");
                      }}
                    >
                      <option>Not run</option>
                      <option>Passed</option>
                      <option>Failed</option>
                    </select>
                  </td>
                  <td>
                    {q.review ? (
                      <button
                        className="btn small"
                        onClick={() => {
                          save(
                            {
                              ...f,
                              qa: f.qa.map((x) =>
                                x.id === q.id ? { ...x, review: false } : x,
                              ),
                            },
                            "QA scope review acknowledged",
                            q.id,
                          );
                          notify("Scope review acknowledged.");
                        }}
                      >
                        Mark reviewed
                      </button>
                    ) : (
                      <span className="muted">Reviewed</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!f.qa.length && (
          <Empty
            title="No QA cases recorded"
            text="Add a case and link it to an active requirement."
          />
        )}
      </section>
      <div className="info-box">
        Release readiness:{" "}
        {f.qa.length > 0 &&
        f.qa.every((q) => q.status === "Passed" && !q.review)
          ? "all recorded cases pass; release approval and rollout checks are still required."
          : "QA evidence is incomplete or has outstanding failures/reviews."}
      </div>
      <Modal open={add} onClose={() => setAdd(false)} title="Add QA case">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            save(
              {
                ...f,
                qa: [
                  ...f.qa,
                  {
                    id: id(f.id + "-QA"),
                    title: String(d.get("title")),
                    status: "Not run",
                    requirementIds: d.get("req") ? [String(d.get("req"))] : [],
                    review: false,
                  },
                ],
              },
              "QA case added",
            );
            setAdd(false);
          }}
        >
          <Field label="Test case">
            <input
              name="title"
              required
              placeholder="What behavior will you verify?"
            />
          </Field>
          <Field label="Linked requirement">
            <select name="req">
              <option value="">Unlinked — review later</option>
              {(f.approved?.requirements || f.draft.requirements).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id} · {r.text.slice(0, 55)}
                </option>
              ))}
            </select>
          </Field>
          <div className="modal-actions">
            <button className="btn primary">Add test case</button>
          </div>
        </form>
      </Modal>
    </>
  );
}
function Release({ f, save }: FeatureProps) {
  const { notify } = useApp();
  const [approved, setApproved] = useState(false);
  return (
    <div className="release-layout">
      <DeliveryPlanEditor f={f} />
      <section className="panel detail-panel">
        <SectionTitle
          title="Release plan"
          subtitle="Deployment is a milestone. A complete launch includes enablement."
        />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            save(
              {
                ...f,
                target: String(d.get("target")),
                actual: String(d.get("actual")),
                rollout: String(d.get("rollout")),
              },
              "Release plan updated",
              "Dates updated explicitly by the product owner.",
            );
            notify("Release plan saved.");
          }}
        >
          <div className="form-grid">
            <Field label="Target release date">
              <input type="date" name="target" defaultValue={f.target} />
            </Field>
            <Field label="Actual release date">
              <input type="date" name="actual" defaultValue={f.actual} />
            </Field>
          </div>
          <p>Next milestone: {f.milestone}</p>
          <Field label="Rollout stage">
            <select name="rollout" defaultValue={f.rollout}>
              {[
                "Not deployed",
                "Internal validation",
                "Pilot",
                "Limited availability",
                "General availability",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
          <button className="btn">Save release plan</button>
        </form>
        <div className="section-spacer">
          <h3>Dependencies</h3>
          {f.dependencies.length ? (
            f.dependencies.map((d) => (
              <div className="dependency" key={d}>
                <Link2 size={15} />
                {d}
              </div>
            ))
          ) : (
            <p className="muted">No dependencies recorded.</p>
          )}
        </div>
      </section>
      <section className="panel detail-panel">
        <SectionTitle
          title="Release checklist"
          action={
            <Badge tone={f.releaseApproval ? "green" : "amber"}>
              {f.releaseApproval ? "Approved" : "Not approved"}
            </Badge>
          }
        />
        <div className="release-checklist">
          {f.release.map((r, i) => (
            <label key={r.label}>
              <input
                type="checkbox"
                checked={r.done}
                onChange={(e) =>
                  save(
                    {
                      ...f,
                      release: f.release.map((x, j) =>
                        j === i ? { ...x, done: e.target.checked } : x,
                      ),
                    },
                    "Release checklist updated",
                    r.label,
                  )
                }
              />
              <span>{r.label}</span>
            </label>
          ))}
        </div>
        <button
          className="btn primary full"
          disabled={f.releaseApproval}
          onClick={() => setApproved(true)}
        >
          <ShieldCheck size={15} />
          {f.releaseApproval
            ? "Release approval recorded"
            : "Review release approval"}
        </button>
        <div className="gtm-box">
          <h3>Market launch</h3>
          <p>
            Outstanding documentation, rollout and GTM work keeps this feature
            visible after release.
          </p>
          <label className="check-label">
            <input
              type="checkbox"
              checked={!f.gtmPending}
              onChange={(e) => {
                save(
                  { ...f, gtmPending: !e.target.checked },
                  "GTM work status updated",
                  e.target.checked
                    ? "Outstanding launch work marked complete."
                    : "Launch work reopened.",
                );
                notify(
                  "Launch status updated. Lifecycle is controlled separately.",
                );
              }}
            />
            All outstanding GTM work is complete
          </label>
        </div>
      </section>
      <Modal
        open={approved}
        onClose={() => setApproved(false)}
        title="Record release approval"
        description="This records a local approval only. It does not deploy, publish or change lifecycle stage."
      >
        <p>
          {f.qa.filter((q) => q.status !== "Passed" || q.review).length} QA
          cases still need verification or review.{" "}
          {f.release.filter((r) => !r.done).length} checklist items are
          incomplete.
        </p>
        <p className="muted">
          Manual approval is allowed in the prototype; it does not certify
          production readiness.
        </p>
        <div className="modal-actions">
          <button className="btn" onClick={() => setApproved(false)}>
            Keep reviewing
          </button>
          <button
            className="btn primary"
            onClick={() => {
              save(
                { ...f, releaseApproval: true },
                "Release approved",
                "Explicit local release approval recorded.",
              );
              setApproved(false);
              notify("Release approval recorded. Nothing was deployed.");
            }}
          >
            Record approval
          </button>
        </div>
      </Modal>
    </div>
  );
}
function Decisions({ f, save }: FeatureProps) {
  const [add, setAdd] = useState(false);
  return (
    <>
      <SectionTitle
        title="Decision log"
        subtitle="Keep the why alongside the what, with its original evidence."
        action={
          <button className="btn primary" onClick={() => setAdd(true)}>
            <Plus size={15} />
            Record decision
          </button>
        }
      />
      <div className="decision-list">
        {f.decisions.map((d) => (
          <article className="panel decision-card" key={d.id}>
            <div className="inline">
              <code>{d.id}</code>
              <Badge tone={d.status === "Confirmed" ? "green" : "amber"}>
                {d.status}
              </Badge>
              <span className="muted">
                {d.owner} · {dateLabel(d.date)}
              </span>
            </div>
            <h3>{d.text}</h3>
            <p>{d.rationale}</p>
            <p className="muted">
              Affected requirements:{" "}
              {d.requirementIds.join(", ") || "None linked"}
            </p>
            <Sources sources={f.sources.filter((s) => s.id === d.sourceId)} />
            {d.sourceId === "local" && (
              <small className="muted">
                Source: explicit product owner decision
              </small>
            )}
          </article>
        ))}
      </div>
      {!f.decisions.length && (
        <Empty
          title="Decisions deserve context"
          text="Record a decision, its rationale and the requirements it affects."
        />
      )}
      <Modal
        open={add}
        onClose={() => setAdd(false)}
        title="Record a product decision"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            save(
              {
                ...f,
                decisions: [
                  {
                    id: id(f.id + "-D"),
                    text: String(d.get("text")),
                    rationale: String(d.get("rationale")),
                    owner: String(d.get("owner")),
                    date: now(),
                    sourceId: String(d.get("source")),
                    requirementIds: d.get("req") ? [String(d.get("req"))] : [],
                    status: String(d.get("status")) as "Confirmed" | "Proposed",
                  },
                  ...f.decisions,
                ],
              },
              "Product decision recorded",
              String(d.get("text")),
            );
            setAdd(false);
          }}
        >
          <Field label="Decision">
            <input name="text" required />
          </Field>
          <Field label="Rationale">
            <textarea name="rationale" required rows={3} />
          </Field>
          <Field label="Decision maker">
            <input name="owner" required defaultValue="You" />
          </Field>
          <div className="form-grid">
            <Field label="Status">
              <select name="status">
                <option>Proposed</option>
                <option>Confirmed</option>
              </select>
            </Field>
            <Field label="Original source">
              <select name="source">
                <option value="local">Product owner decision</option>
                {f.sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Affected requirement">
            <select name="req">
              <option value="">None linked</option>
              {(f.approved?.requirements || f.draft.requirements).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id}
                </option>
              ))}
            </select>
          </Field>
          <div className="modal-actions">
            <button className="btn primary">Record decision</button>
          </div>
        </form>
      </Modal>
    </>
  );
}
