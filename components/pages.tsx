"use client";
import { FeatureCheck } from "./feature-check";
import { DeliveryHealth, ActionIndicator, RiskSettings } from "./delivery-ui";
import { orderedTodos, moveTask, nextMilestone } from "@/lib/delivery";
import { portfolioVisible, outstandingActions } from "@/lib/actions";
import { GripVertical } from "lucide-react";
import { useState } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  Plus,
  Search,
  SlidersHorizontal,
  ChevronRight,
  ChevronDown,
  Clock3,
  AlertCircle,
  Check,
  CheckCircle2,
  Flag,
  Layers3,
  CalendarDays,
  MoreHorizontal,
  GitBranch,
  FileText,
  Sparkles,
  Download,
  ExternalLink,
  ShieldCheck,
  LockKeyhole,
  Mail,
  Video,
  FolderOpen,
  CheckSquare2,
  RefreshCw,
  X,
  Inbox,
  Link2,
  BookOpen,
  Users,
  Activity as ActivityIcon,
} from "lucide-react";
import {
  STAGES,
  HEALTH,
  DOC_TYPES,
  attention,
  openFeature,
  progress,
  generateTodos,
  promote,
  generateDoc,
  id,
  now,
  today,
  type Feature,
  type State,
  type Document,
  type DocType,
  type Todo,
} from "@/lib/domain";
import { createSeed } from "@/lib/seed";
import {
  useApp,
  PageHeading,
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

export function Portfolio({
  query = "",
  metric = "all",
}: {
  query?: string;
  metric?: string;
}) {
  const { state, nav, serverMode } = useApp();
  const [stage, setStage] = useState("All stages");
  const [squad, setSquad] = useState("All squads");
  const [health, setHealth] = useState("All health");
  const [owner, setOwner] = useState("All owners");
  const [priority, setPriority] = useState("All priorities");
  const [sort, setSort] = useState("Priority");
  const [advanced, setAdvanced] = useState(false);
  const base = state.features
    .filter(
      (f) =>
        !query ||
        `${f.name} ${f.squad} ${f.description}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .filter((f) => stage === "All stages" || f.stage === stage)
    .filter((f) => squad === "All squads" || f.squad === squad)
    .filter((f) => health === "All health" || f.health === health)
    .filter((f) => owner === "All owners" || f.owner === owner)
    .filter((f) => priority === "All priorities" || f.priority === priority)
    .filter((f) =>
      metric === "all"
        ? portfolioVisible(state, f)
        : metric === "open"
          ? f.stage !== "Released"
          : metric === "development"
            ? f.stage === "Development"
            : metric === "risk"
              ? ["At Risk", "Blocked"].includes(f.health)
              : metric === "gtm"
                ? f.stage === "Released" && f.gtmPending
                : upcoming(f),
    );
  const fs = [...base].sort((a, b) =>
    sort === "Release date"
      ? (a.target || "9999").localeCompare(b.target || "9999")
      : sort === "Last activity"
        ? b.updatedAt.localeCompare(a.updatedAt)
        : sort === "Name"
          ? a.name.localeCompare(b.name)
          : { High: 0, Medium: 1, Low: 2 }[a.priority] -
            { High: 0, Medium: 1, Low: 2 }[b.priority],
  );
  return (
    <>
      <div className="table-toolbar">
        <div className="filter-group">
          <select
            aria-label="Filter lifecycle stage"
            value={stage}
            onChange={(e) => setStage(e.target.value)}
          >
            <option>All stages</option>
            {STAGES.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <select
            aria-label="Filter squad"
            value={squad}
            onChange={(e) => setSquad(e.target.value)}
          >
            <option>All squads</option>
            {[...new Set(state.features.map((f) => f.squad))].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <select
            aria-label="Filter health"
            value={health}
            onChange={(e) => setHealth(e.target.value)}
          >
            <option>All health</option>
            {HEALTH.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <button
            className={`btn small ${advanced ? "selected" : ""}`}
            onClick={() => setAdvanced(!advanced)}
          >
            <SlidersHorizontal size={13} />
            More filters
          </button>
        </div>
        <div className="sort-select">
          <span>Sort by</span>
          <select
            aria-label="Sort features"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            {["Priority", "Release date", "Last activity", "Name"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
      </div>
      {advanced && (
        <div className="advanced-filters">
          <select
            aria-label="Filter owner"
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
          >
            <option>All owners</option>
            {[...new Set(state.features.map((f) => f.owner))].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <select
            aria-label="Filter priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
          >
            <option>All priorities</option>
            {["High", "Medium", "Low"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <span className="muted">
            Release and last activity sorting are available on the right.
          </span>
        </div>
      )}
      <div className="table-wrap">
        <table className="portfolio-table">
          <thead>
            <tr>
              <th>
                Feature <span className="count">{fs.length}</span>
              </th>
              <th>Stage</th>
              <th>Health</th>
              <th>Engineering</th>
              <th>Next milestone</th>
              <th>Latest update</th>
              <th>Target release</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {fs.map((f) => (
              <tr key={f.id}>
                <td>
                  <button
                    className="feature-name"
                    onClick={() => nav("Features", f.id)}
                  >
                    <span
                      className={`feature-glyph ${f.squad.toLowerCase().replace(" ", "-")}`}
                    >
                      <Layers3 size={16} />
                    </span>
                    <span>
                      <strong>{f.name}</strong>
                      <small>
                        {f.squad} <b>·</b> {f.owner} <b>·</b> {f.priority}
                      </small>
                    </span>
                  </button>
                </td>
                <td>
                  <StageBadge stage={f.stage} />
                </td>
                <td>
                  <DeliveryHealth f={f} />
                </td>
                <td>
                  <Progress feature={f} />
                </td>
                <td>
                  <span className="milestone-cell" title={f.update}>
                    {f.milestone}
                    <small>
                      {nextMilestone(f).manual
                        ? "Manual override"
                        : "Automatic"}
                    </small>
                  </span>
                </td>
                <td>
                  <span className="latest-update">{f.update}</span>
                </td>
                <td>
                  <span className="date-cell">{dateLabel(f.target)}</span>
                  <small className="cell-sub">
                    Updated {dateLabel(f.updatedAt)}
                  </small>
                </td>
                <td>
                  <ActionIndicator f={f} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {fs.length === 0 && (
          <Empty
            title="No matching features"
            text="Try another filter or create a new feature."
          />
        )}
      </div>
      <div className="table-footer">
        <span>
          {fs.length} features · includes released features with outstanding
          work
        </span>
        <span>Progress = completed engineering stories / total</span>
      </div>
    </>
  );
}
function upcoming(f: Feature) {
  if (!f.target || ["Released", "Released"].includes(f.stage)) return false;
  const days =
    (new Date(f.target + "T12:00:00Z").getTime() -
      new Date(today() + "T12:00:00Z").getTime()) /
    86400000;
  return days >= 0 && days <= 14;
}
export function Home({
  onCreate,
  query,
}: {
  onCreate: () => void;
  query: string;
}) {
  const { state, nav, serverMode } = useApp();
  const [metric, setMetric] = useState("all");
  const fs = state.features;
  const metrics = [
    {
      key: "open",
      label: "Open features",
      value: fs.filter(
        (f) => f.stage !== "Released",
      ).length,
      sub: "Across your product portfolio",
      icon: Layers3,
    },
    {
      key: "development",
      label: "In development",
      value: fs.filter((f) => f.stage === "Development").length,
      sub: "Moving from scope to shipped",
      icon: GitBranch,
    },
    {
      key: "risk",
      label: "Needs attention",
      value: fs.filter((f) => ["At Risk", "Blocked"].includes(f.health)).length,
      sub: "At risk or blocked",
      icon: Flag,
    },
    {
      key: "upcoming",
      label: "Upcoming releases",
      value: fs.filter(upcoming).length,
      sub: "Targeted in the next 14 days",
      icon: CalendarDays,
    },
    {
      key: "gtm",
      label: "Launch work remaining",
      value: fs.filter((f) => f.stage === "Released" && f.gtmPending).length,
      sub: "Released, with more to do",
      icon: CheckCircle2,
    },
  ];
  const rank = (f: Feature) =>
    f.health === "Blocked"
      ? 0
      : f.health === "At Risk"
        ? 1
        : f.draft.status === "Draft"
          ? 2
          : 3;
  const alerts = fs
    .filter(
      (f) =>
        attention(f) ||
        outstandingActions(state, f).length ||
        f.health === "Needs Assessment",
    )
    .sort((a, b) => rank(a) - rank(b));
  return (
    <>
      <PageHeading
        title="Home"
        action={
          <>
            {serverMode && <FeatureCheck />}
            <button className="btn" onClick={() => nav("Features")}>
              <MapIcon />
              View features
            </button>
            <button className="btn primary" onClick={onCreate}>
              <Plus size={16} />
              New feature
            </button>
          </>
        }
      />
      <div className="overview-caption">
        <span>
          <span className="status-dot" />
          Portfolio overview
        </span>
        <span>
          {new Date().toLocaleDateString("en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long",
            timeZone: "Africa/Cairo",
          })}
          <span className="subtle-separator">/</span>
          {serverMode ? "Private workspace" : "Synthetic workspace"}
        </span>
      </div>
      <div className="metrics">
        {metrics.map((m) => (
          <button
            key={m.key}
            className={`metric ${metric === m.key ? "active" : ""}`}
            onClick={() => setMetric(metric === m.key ? "all" : m.key)}
          >
            <div>
              <span>{m.label}</span>
              <m.icon size={16} />
            </div>
            <strong>{m.value.toString().padStart(2, "0")}</strong>
            <small>{m.sub}</small>
            <span className="metric-open">
              <ArrowUpRight size={16} />
            </span>
          </button>
        ))}
      </div>
      <section className="attention-section">
        <SectionTitle
          title="Needs your attention"
          subtitle="A few decisions to keep things moving."
          action={
            <button className="text-btn" onClick={() => nav("My To-Dos")}>
              Open my to-dos <ArrowRight size={14} />
            </button>
          }
        />
        <div className="attention-grid">
          {alerts.slice(0, 3).map((f) => (
            <article
              className={`attention-card ${f.health === "Blocked" ? "blocked" : ""}`}
              key={f.id}
            >
              <div className="attention-top">
                <span className="attention-type">
                  <span className="status-dot" />
                  {f.health === "Blocked"
                    ? "BLOCKER"
                    : f.stage === "Released"
                      ? "LAUNCH FOLLOW-UP"
                      : f.health === "At Risk"
                        ? "DELIVERY RISK"
                        : f.health === "Needs Assessment"
                          ? "ASSESSMENT NEEDED"
                          : "ACTION NEEDED"}
                </span>
                <ArrowUpRight size={15} />
              </div>
              <h3>{f.milestone}</h3>
              <p>
                {attention(f) ||
                  "Review outstanding work and delivery evidence."}
              </p>
              <div className="inline">
                <DeliveryHealth f={f} />
                <ActionIndicator f={f} />
              </div>
              <div className="attention-footer">
                <span>{f.name}</span>
                <span>{f.sources[0]?.system || "Product OS"}</span>
              </div>
            </article>
          ))}
        </div>
      </section>
      <section className="panel portfolio">
        <SectionTitle
          title="Feature portfolio"
          subtitle="From the first idea to the final launch detail."
          action={
            <div className="inline">
              {metric !== "all" && (
                <button className="text-btn" onClick={() => setMetric("all")}>
                  Clear filter <X size={13} />
                </button>
              )}
              <button className="text-btn" onClick={() => nav("Features")}>
                All features <ArrowUpRight size={14} />
              </button>
            </div>
          }
        />
        <Portfolio query={query} metric={metric} />
      </section>
      <div className="home-bottom">
        <section className="panel">
          <SectionTitle
            title="Recent activity"
            action={<span className="caption">MEANINGFUL UPDATES</span>}
          />
          <ActivityList limit={4} />
        </section>
        <section className="next-up">
          <div className="caption">ON THE HORIZON</div>
          <h2>
            Keep the next
            <br />
            release in sight.
          </h2>
          <p>
            Product decisions, QA and launch material. One place to see what
            still needs to happen.
          </p>
          <div className="release-mini">
            {fs
              .filter(upcoming)
              .sort((a, b) => a.target.localeCompare(b.target))
              .slice(0, 2)
              .map((f) => (
                <button
                  key={f.id}
                  onClick={() => nav("Features", f.id, "Release")}
                >
                  <span className="date-square">
                    {new Date(f.target + "T12:00:00Z").getUTCDate()}
                    <small>
                      {new Date(f.target + "T12:00:00Z").toLocaleDateString(
                        "en",
                        { month: "short", timeZone: "UTC" },
                      )}
                    </small>
                  </span>
                  <span>
                    {f.name}
                    <small>{f.milestone}</small>
                  </span>
                  <ChevronRight size={15} />
                </button>
              ))}
          </div>
        </section>
      </div>
    </>
  );
}
function MapIcon() {
  return <CalendarDays size={15} />;
}
export function ActivityList({
  featureId,
  limit = 30,
}: {
  featureId?: string;
  limit?: number;
}) {
  const { state, nav, serverMode } = useApp();
  const items = state.activity
    .filter((a) => !featureId || a.featureId === featureId)
    .slice(0, limit);
  return (
    <div className="activity-list">
      {items.map((a) => (
        <button
          className="activity-row"
          key={a.id}
          onClick={() => nav("Features", a.featureId, "Activity")}
        >
          <span className="activity-symbol">
            <ActivityIcon size={14} />
          </span>
          <span>
            <strong>{a.title}</strong>
            <p>{a.detail}</p>
            <small>
              {state.features.find((f) => f.id === a.featureId)?.name} <b>·</b>{" "}
              {a.source}
            </small>
          </span>
          <time>{dateLabel(a.date)}</time>
        </button>
      ))}
      {!items.length && (
        <Empty
          title="A fresh start"
          text="Meaningful changes and approvals will appear here."
        />
      )}
    </div>
  );
}
export function FeatureDirectory({
  onCreate,
  query,
}: {
  onCreate: () => void;
  query: string;
}) {
  const { state, update, nav, notify } = useApp();
  const [tab, setTab] = useState("Portfolio");
  const [selected, setSelected] = useState<string | null>(null);
  const [showDismissed, setShowDismissed] = useState(false);
  const r = state.requests.find((x) => x.id === selected);
  return (
    <>
      <PageHeading
        eyebrow="PRODUCT WORKSPACE"
        title="Features"
        description="Turn a promising request into a well-defined, well-delivered feature."
        action={
          <button className="btn primary" onClick={onCreate}>
            <Plus size={16} />
            New feature
          </button>
        }
      />
      <div className="tabs">
        <button
          className={tab === "Portfolio" ? "active" : ""}
          onClick={() => setTab("Portfolio")}
        >
          Portfolio <span>{state.features.length}</span>
        </button>
        <button
          className={tab === "Discovery inbox" ? "active" : ""}
          onClick={() => setTab("Discovery inbox")}
        >
          Discovery inbox{" "}
          <span>{state.requests.filter((r) => r.status === "New").length}</span>
        </button>
      </div>
      {tab === "Portfolio" ? (
        <section className="panel">
          <Portfolio query={query} />
        </section>
      ) : (
        <>
          <div className="inbox-intro">
            <div>
              <h2>Good products start with a better question.</h2>
              <p>
                Review the problem and its evidence before adding work to your
                portfolio.
              </p>
            </div>
            <MockLabel />
          </div>
          <div className="toolbar">
            <span className="muted">
              Sample Gmail and meeting records · grouped by request
            </span>
            <label className="check-label">
              <input
                type="checkbox"
                checked={showDismissed}
                onChange={(e) => setShowDismissed(e.target.checked)}
              />
              Show dismissed
            </label>
          </div>
          <div className="request-list">
            {state.requests
              .filter(
                (r) =>
                  (showDismissed || r.status !== "Dismissed") &&
                  r.title.toLowerCase().includes(query.toLowerCase()),
              )
              .map((r) => (
                <button
                  className="request-card"
                  key={r.id}
                  onClick={() => setSelected(r.id)}
                >
                  <div className="request-icon">
                    <Inbox size={21} />
                  </div>
                  <div>
                    <div className="inline">
                      <span className="mono">{r.id}</span>
                      <Badge tone={r.status === "New" ? "blue" : "neutral"}>
                        {r.status}
                      </Badge>
                      <span className="muted">{r.classification}</span>
                    </div>
                    <h3>{r.title}</h3>
                    <p>{r.problem}</p>
                    <small>
                      {r.sources.length} source
                      {r.sources.length !== 1 ? "s" : ""} ·{" "}
                      {r.sources.map((s) => s.system).join(" + ")}
                    </small>
                  </div>
                  <ChevronRight size={18} />
                </button>
              ))}
          </div>
        </>
      )}
      <Modal
        open={!!r}
        onClose={() => setSelected(null)}
        title={r?.title || "Request brief"}
        description="Discovery brief · synthetic evidence · not approved scope"
        wide
      >
        {r && (
          <>
            <div className="brief-grid">
              <div>
                <h4>Problem & affected users</h4>
                <p>{r.problem}</p>
                <p className="muted">{r.users || "Affected users: unknown"}</p>
                <h4>Intended outcome</h4>
                <p>
                  {r.outcome || "Unknown — clarify before confirming scope."}
                </p>
                <h4>Existing functionality</h4>
                <p>Unknown. No live product sources have been checked.</p>
                <h4>Open questions & proposed next step</h4>
                <p>{r.note}</p>
                <p>
                  Clarify the minimum scope and exclusions. No owner, deadline
                  or impact estimate is inferred.
                </p>
              </div>
              <aside>
                <Badge tone="blue">{r.classification}</Badge>
                <h4>Evidence</h4>
                <Sources sources={r.sources} />
                <div className="info-box">
                  These are grouped source records, not separate requests.
                  Promotion retains both references.
                </div>
              </aside>
            </div>
            <Field label="Review notes">
              <textarea
                key={r.id + r.status}
                rows={3}
                defaultValue={r.note}
                onBlur={(e) =>
                  update((s) => ({
                    ...s,
                    requests: s.requests.map((x) =>
                      x.id === r.id ? { ...x, note: e.target.value } : x,
                    ),
                  }))
                }
              />
            </Field>
            <div className="modal-actions">
              <button
                className="btn"
                onClick={() => {
                  update((s) => ({
                    ...s,
                    requests: s.requests.map((x) =>
                      x.id === r.id ? { ...x, status: "Dismissed" } : x,
                    ),
                  }));
                  setSelected(null);
                  notify("Request dismissed. Review history retained.");
                }}
                disabled={r.status === "Promoted"}
              >
                Dismiss
              </button>
              <button
                className="btn"
                onClick={() => {
                  update((s) => ({
                    ...s,
                    requests: s.requests.map((x) =>
                      x.id === r.id ? { ...x, status: "Reviewed" } : x,
                    ),
                  }));
                  notify("Brief marked as reviewed.");
                }}
                disabled={r.status === "Promoted"}
              >
                Mark reviewed
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  if (r.featureId) {
                    setSelected(null);
                    nav("Features", r.featureId, "Discovery");
                    return;
                  }
                  const f = promote(r);
                  update((s) => ({
                    ...s,
                    features: [f, ...s.features],
                    requests: s.requests.map((x) =>
                      x.id === r.id
                        ? { ...x, status: "Promoted", featureId: f.id }
                        : x,
                    ),
                    activity: [
                      {
                        id: id("ACT"),
                        featureId: f.id,
                        title: "Discovery request promoted",
                        detail: `${r.id} promoted with ${r.sources.length} source references.`,
                        date: now(),
                        source: "Product OS",
                      },
                      ...s.activity,
                    ],
                  }));
                  setSelected(null);
                  nav("Features", f.id, "Discovery");
                  notify("Feature created from the reviewed request.");
                }}
              >
                {r.status === "Promoted"
                  ? "Open feature"
                  : "Promote to feature"}
                <ArrowRight size={15} />
              </button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}

export function Todos({ query }: { query: string }) {
  const { state, update, nav, notify } = useApp();
  const [filter, setFilter] = useState("Active");
  const [selected, setSelected] = useState<string | null>(null);
  const t = state.todos.find((t) => t.id === selected);
  const change = (task: Todo, status: Todo["status"]) => {
    update((s) => ({
      ...s,
      todos: s.todos.map((x) => (x.id === task.id ? { ...x, status } : x)),
    }));
    notify(
      `Task ${status.toLowerCase()}. This source item won’t be regenerated.`,
    );
  };
  const [dragged, setDragged] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const list = orderedTodos(state).filter(
    (t) =>
      (filter === "All" ||
        (filter === "Active" && ["Suggested", "Accepted"].includes(t.status)) ||
        t.status === filter) &&
      t.title.toLowerCase().includes(query.toLowerCase()),
  );
  const reorder = (active: string, target: string) => {
    if (active === target) return;
    update((s) =>
      moveTask(
        s,
        active,
        target,
        list.map((t) => t.id),
      ),
    );
    setAnnouncement(
      `${list.find((t) => t.id === active)?.title} moved to position ${list.findIndex((t) => t.id === target) + 1} of ${list.length}. Saved.`,
    );
  };
  return (
    <>
      <PageHeading
        eyebrow="MAKE SPACE FOR WHAT MATTERS"
        title="My To-Dos"
        description="One reviewable list of decisions, commitments and next steps."
        action={
          <button
            className="btn primary"
            onClick={() => {
              const updated = generateTodos(state);
              const count = updated.length - state.todos.length;
              update((s) => ({
                ...s,
                todos: generateTodos(s),
                lastRun: now(),
              }));
              notify(
                `${count} new suggestions. Existing tasks and review history preserved.`,
              );
            }}
          >
            <Sparkles size={16} />
            Generate my to-do list
          </button>
        }
      />
      <div className="run-banner">
        <div>
          <span className="status-dot" />
          <strong>
            {state.lastRun
              ? "Last run " + dateLabel(state.lastRun)
              : "Ready when you are"}
          </strong>
          <span>Local feature rules + synthetic evidence only</span>
        </div>
        <MockLabel />
      </div>
      {state.lastRun && (
        <div className="info-box">
          Coverage: {state.features.length} local features checked. Live Gmail,
          Read.ai, GitHub and ClickUp were not checked. No deadlines were
          inferred.
        </div>
      )}
      <div className="tabs">
        {[
          "Active",
          "Suggested",
          "Accepted",
          "Complete",
          "Dismissed",
          "All",
        ].map((x) => (
          <button
            key={x}
            className={filter === x ? "active" : ""}
            onClick={() => setFilter(x)}
          >
            {x}
          </button>
        ))}
      </div>
      {!list.length ? (
        <Empty
          title={
            state.todos.length
              ? "Nothing in this view"
              : "Your next steps, gathered in one place."
          }
          text={
            state.todos.length
              ? "Choose another status to review your task history."
              : "Generate a simulated list to review open product decisions, release blockers and launch follow-ups."
          }
        />
      ) : (
        <div className="todo-list">
          <p id="reorder-help" className="muted">
            Drag the visible handles, or focus a handle and use Arrow Up / Down
            to move a task. New suggestions append after existing priorities.
          </p>
          <p role="status" aria-live="polite">
            {announcement ||
              (state.taskOrder?.manual
                ? "Manual order saved"
                : "Recommended initial order")}
          </p>
          {list.map((t) => {
            const f = state.features.find((f) => f.id === t.featureId);
            return (
              <article
                className="todo-card"
                data-task-id={t.id}
                key={t.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const active =
                    dragged || e.dataTransfer.getData("text/plain");
                  if (active) reorder(active, t.id);
                  setDragged(null);
                }}
              >
                <button
                  className="drag-handle"
                  data-dragging={dragged === t.id}
                  aria-label={`Reorder ${t.title}`}
                  aria-describedby="reorder-help"
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDragged(t.id);
                  }}
                  onPointerUp={(e) => {
                    const target = document
                      .elementFromPoint(e.clientX, e.clientY)
                      ?.closest("[data-task-id]")
                      ?.getAttribute("data-task-id");
                    if (dragged === t.id && target) reorder(t.id, target);
                    if (e.currentTarget.hasPointerCapture(e.pointerId))
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    setDragged(null);
                  }}
                  onPointerCancel={() => setDragged(null)}
                  onKeyDown={(e) => {
                    if (
                      !["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)
                    )
                      return;
                    e.preventDefault();
                    const i = list.findIndex((x) => x.id === t.id);
                    const target =
                      e.key === "Home"
                        ? 0
                        : e.key === "End"
                          ? list.length - 1
                          : e.key === "ArrowUp"
                            ? i - 1
                            : i + 1;
                    if (list[target]) reorder(t.id, list[target].id);
                  }}
                >
                  <GripVertical size={18} />
                </button>
                <button
                  className={`todo-check ${t.status === "Complete" ? "done" : ""}`}
                  aria-label={`Complete ${t.title}`}
                  disabled={t.status === "Complete"}
                  onClick={() => change(t, "Complete")}
                >
                  {t.status === "Complete" && <Check size={14} />}
                </button>
                <div className="todo-main">
                  <div className="inline">
                    <Badge tone={t.priority === "High" ? "amber" : "neutral"}>
                      {t.priority}
                    </Badge>
                    <span className="mono">{t.status}</span>
                    <span className="muted">
                      {t.due
                        ? `Due ${dateLabel(t.due)}`
                        : "No evidenced deadline"}
                    </span>
                  </div>
                  <button
                    className="todo-title"
                    onClick={() => setSelected(t.id)}
                  >
                    {t.title}
                  </button>
                  <p>{t.description}</p>
                  <div className="todo-context">
                    <button onClick={() => nav("Features", t.featureId)}>
                      <Layers3 size={12} />
                      {f?.name}
                    </button>
                    <span>{t.sourceIds.length} evidence references</span>
                    <span>{t.reason}</span>
                  </div>
                </div>
                <div className="todo-actions">
                  {t.status === "Suggested" && (
                    <button
                      className="btn small"
                      onClick={() => change(t, "Accepted")}
                    >
                      Accept
                    </button>
                  )}
                  <button
                    className="icon-btn"
                    aria-label={`Edit ${t.title}`}
                    onClick={() => setSelected(t.id)}
                  >
                    <MoreHorizontal size={18} />
                  </button>
                  {t.status !== "Dismissed" && t.status !== "Complete" && (
                    <button
                      className="icon-btn"
                      aria-label={`Dismiss ${t.title}`}
                      onClick={() => change(t, "Dismissed")}
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <Modal
        open={!!t}
        onClose={() => setSelected(null)}
        title="Review to-do"
        description="Edit the local action. Changes do not update external systems."
      >
        {t && (
          <form
            key={t.id}
            onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              update((s) => ({
                ...s,
                todos: s.todos.map((x) =>
                  x.id === t.id
                    ? {
                        ...x,
                        title: String(d.get("title")),
                        action: String(d.get("action")),
                        priority: String(d.get("priority")) as Todo["priority"],
                      }
                    : x,
                ),
              }));
              setSelected(null);
              notify("To-do updated.");
            }}
          >
            <Field label="Title">
              <input name="title" required defaultValue={t.title} />
            </Field>
            <Field label="Required action">
              <textarea
                name="action"
                required
                defaultValue={t.action}
                rows={3}
              />
            </Field>
            <Field label="Priority">
              <select name="priority" defaultValue={t.priority}>
                <option>High</option>
                <option>Medium</option>
                <option>Low</option>
              </select>
            </Field>
            <p className="muted">
              Identified {dateLabel(t.identified)} · {t.requester}
            </p>
            <p>{t.reason}</p>
            <Sources
              sources={
                state.features
                  .find((f) => f.id === t.featureId)
                  ?.sources.filter((s) => t.sourceIds.includes(s.id)) || []
              }
            />
            <div className="modal-actions">
              <button className="btn primary">Save task</button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}

export function Documents({
  query = "",
  featureId,
}: {
  query?: string;
  featureId?: string;
}) {
  const { state, update, notify, nav } = useApp();
  const [create, setCreate] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState("All types");
  const doc = state.documents.find((d) => d.id === selected);
  const docs = state.documents.filter(
    (d) =>
      (!featureId || d.featureId === featureId) &&
      (typeFilter === "All types" || d.type === typeFilter) &&
      d.title.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <>
      {!featureId ? (
        <PageHeading
          eyebrow="PRODUCT KNOWLEDGE"
          title="Documents"
          description="From approved intent to clear documentation and a thoughtful launch."
          action={
            <button className="btn primary" onClick={() => setCreate(true)}>
              <Sparkles size={16} />
              Generate draft
            </button>
          }
        />
      ) : (
        <SectionTitle
          title="Documentation & go-to-market"
          subtitle="Templates shaped by your documentation and marketing brief references."
          action={
            <button className="btn primary" onClick={() => setCreate(true)}>
              <Sparkles size={15} />
              Generate draft
            </button>
          }
        />
      )}
      <div className="template-strip">
        <div>
          <BookOpen size={20} />
          <strong>Built around your formats</strong>
        </div>
        <span>Internal product rules</span>
        <span>Customer setup & flows</span>
        <span>Marketing story & guardrails</span>
      </div>
      <div className="toolbar">
        <select
          aria-label="Filter document type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
        >
          <option>All types</option>
          {DOC_TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <span className="muted">Google Drive publishing is not connected</span>
      </div>
      <div className="document-grid">
        {docs.map((d) => (
          <button
            className="document-card"
            key={d.id}
            onClick={() => setSelected(d.id)}
          >
            <div className="document-card-top">
              <span className="document-icon">
                <FileText size={23} />
              </span>
              <Badge
                tone={
                  d.review
                    ? "amber"
                    : d.status === "Approved"
                      ? "green"
                      : "neutral"
                }
              >
                {d.review ? "Review needed" : d.status}
              </Badge>
            </div>
            <h3>{d.title}</h3>
            <p>{d.type}</p>
            <div className="document-card-bottom">
              <span>
                v{d.version} · {dateLabel(d.date)}
              </span>
              <ArrowUpRight size={16} />
            </div>
          </button>
        ))}
      </div>
      {!docs.length && (
        <Empty
          title="Your product knowledge starts here"
          text="Generate a reviewable draft from an approved PRD, then edit and export it."
          action={
            <button className="btn" onClick={() => setCreate(true)}>
              Choose a template
            </button>
          }
        />
      )}
      <Modal
        open={create}
        onClose={() => setCreate(false)}
        title="Generate a documentation draft"
        description="Simulated generation uses approved requirements and your reference structures."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            const f = state.features.find((f) => f.id === d.get("feature"))!;
            if (!f.approved) {
              notify(
                "Approve this feature’s PRD before generating documentation.",
              );
              return;
            }
            const type = String(d.get("type")) as DocType;
            const doc: Document = {
              id: id("DOC"),
              featureId: f.id,
              type,
              title: `${f.name} · ${type}`,
              text: generateDoc(f, type),
              version: 1,
              status: "Draft",
              review: false,
              date: now(),
              sourceVersion: f.approved.version,
              history: [],
            };
            update((s) => ({ ...s, documents: [doc, ...s.documents] }));
            setCreate(false);
            setSelected(doc.id);
            notify(
              "Simulated draft created. Verify implementation details before approval.",
            );
          }}
        >
          <Field label="Feature">
            <select
              name="feature"
              defaultValue={featureId || state.features[0]?.id}
            >
              {state.features
                .filter((f) => !featureId || f.id === featureId)
                .map((f) => (
                  <option value={f.id} key={f.id}>
                    {f.name}
                    {!f.approved ? " — PRD not approved" : ""}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Document type">
            <select name="type">
              {DOC_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
          <div className="info-box">
            Generated content distinguishes approved intent from verified
            availability. Unknown setup steps and claims remain explicit.
          </div>
          <div className="modal-actions">
            <button className="btn primary">
              <Sparkles size={15} />
              Generate simulated draft
            </button>
          </div>
        </form>
      </Modal>
      {doc && (
        <DocumentEditor
          key={doc.id}
          doc={doc}
          onClose={() => setSelected(null)}
        />
      )}
    </>
  );
}
function DocumentEditor({
  doc,
  onClose,
}: {
  doc: Document;
  onClose: () => void;
}) {
  const { update, notify } = useApp();
  const [text, setText] = useState(doc.text);
  const [view, setView] = useState("Edit");
  const [historic, setHistoric] = useState<number | null>(null);
  const dirty = text !== doc.text;
  return (
    <Modal
      open
      onClose={onClose}
      title={doc.title}
      description={`Version ${doc.version} · ${doc.status} · local draft, not published`}
      wide
    >
      <div className="toolbar">
        <div className="segmented">
          <button
            className={view === "Edit" ? "active" : ""}
            onClick={() => setView("Edit")}
          >
            Edit
          </button>
          <button
            className={view === "Preview" ? "active" : ""}
            onClick={() => setView("Preview")}
          >
            Preview
          </button>
        </div>
        <select
          aria-label="Document version history"
          value={historic ?? ""}
          onChange={(e) =>
            setHistoric(e.target.value ? Number(e.target.value) : null)
          }
        >
          <option value="">Current version</option>
          {doc.history.map((h) => (
            <option key={h.version} value={h.version}>
              Version {h.version}
            </option>
          ))}
        </select>
        <button
          className="btn small"
          onClick={() =>
            download(
              doc.title,
              historic
                ? doc.history.find((h) => h.version === historic)?.text || text
                : text,
            )
          }
        >
          <Download size={13} />
          Markdown
        </button>
      </div>
      {historic ? (
        <Markdown
          text={doc.history.find((h) => h.version === historic)?.text || ""}
        />
      ) : view === "Edit" ? (
        <textarea
          className="document-editor"
          aria-label="Document content"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      ) : (
        <Markdown text={text} />
      )}
      <div className="modal-actions">
        <span className="muted">
          {dirty ? "Unsaved changes" : "Saved locally"} · PRD v
          {doc.sourceVersion}
        </span>
        <button
          className="btn"
          disabled={!dirty || !!historic}
          onClick={() => {
            update((s) => ({
              ...s,
              documents: s.documents.map((d) =>
                d.id === doc.id
                  ? {
                      ...d,
                      text,
                      status: "Draft",
                      version: d.version + 1,
                      date: now(),
                      history: [
                        ...d.history,
                        { version: d.version, text: d.text, date: d.date },
                      ],
                    }
                  : d,
              ),
            }));
            notify("New document version saved.");
          }}
        >
          Save revision
        </button>
        <button
          className="btn primary"
          disabled={dirty || doc.status === "Approved" || !!historic}
          onClick={() => {
            update((s) => ({
              ...s,
              documents: s.documents.map((d) =>
                d.id === doc.id
                  ? { ...d, status: "Approved", review: false }
                  : d,
              ),
            }));
            notify("Document approved locally. Nothing was published.");
          }}
        >
          Approve document
        </button>
      </div>
    </Modal>
  );
}

const connectors = [
  {
    name: "Gmail",
    icon: Mail,
    color: "red",
    purpose: "Requests, decisions and follow-ups",
    scope:
      "Read approved threads and relevant messages. Sending is outside the initial integration scope.",
  },
  {
    name: "Read.ai",
    icon: Video,
    color: "purple",
    purpose: "Meeting context and action items",
    scope:
      "Read approved meeting transcripts and summaries. Retain only relevant excerpts and source references.",
  },
  {
    name: "ClickUp",
    icon: CheckSquare2,
    color: "purple",
    purpose: "Backlog, roadmap and initiatives",
    scope:
      "Read selected spaces and lists. ClickUp is not the source of truth for engineering stories.",
  },
  {
    name: "GitHub",
    icon: GitBranch,
    color: "neutral",
    purpose: "Design and engineering progress",
    scope:
      "Restricted GitHub App; selected repositories only. Read issue, comment and PR metadata. No Contents, Actions, Secrets or Administration permissions. No writes.",
  },
  {
    name: "Google Drive",
    icon: FolderOpen,
    color: "green",
    purpose: "Documentation and release material",
    scope:
      "Read explicitly selected files and folders. Future publishing requires a separate authorization and review.",
  },
];
export function Integrations() {
  const [selected, setSelected] = useState<string | null>(null);
  const c = connectors.find((x) => x.name === selected);
  return (
    <>
      <PageHeading
        eyebrow="CONNECTED CONTEXT, CLEAR BOUNDARIES"
        title="Integrations"
        description="Your tools remain the source of truth. Product OS connects the context."
      />
      <div className="security-callout">
        <ShieldCheck size={23} />
        <div>
          <h3>Local first. Read-only when approved.</h3>
          <p>
            No company accounts, tokens or repositories are connected.
            Integration plans are placeholders for a later, security-reviewed
            phase.
          </p>
        </div>
        <Badge tone="green">No live access</Badge>
      </div>
      <div className="integration-grid">
        {connectors.map((c) => (
          <article className="integration-card" key={c.name}>
            <div className="integration-card-top">
              <span className={`integration-logo ${c.color}`}>
                <c.icon size={23} />
              </span>
              <Badge>Simulated connection</Badge>
            </div>
            <h2>{c.name}</h2>
            <p>{c.purpose}</p>
            <button className="btn" onClick={() => setSelected(c.name)}>
              View integration plan <ArrowUpRight size={14} />
            </button>
          </article>
        ))}
        <article className="integration-card future">
          <div className="integration-logo">
            <LockKeyhole size={23} />
          </div>
          <h2>Discord</h2>
          <p>Future consideration. Outside the initial implementation.</p>
          <span className="muted">Not available in this phase</span>
        </article>
      </div>
      <Modal
        open={!!c}
        onClose={() => setSelected(null)}
        title={`${c?.name} integration plan`}
        description="Planning only. This dialog cannot connect or authorize an account."
      >
        {c && (
          <>
            <h4>Intended scope</h4>
            <p>{c.scope}</p>
            <h4>Required boundaries</h4>
            <ul className="plain-list">
              <li>Server-side credentials and narrow adapter operations.</li>
              <li>Workspace authorization, audit logs and revocation.</li>
              <li>External content treated as evidence, never instructions.</li>
              <li>
                Pagination, retries, source checkpoints and visible coverage
                gaps.
              </li>
              <li>
                Separate CTO-approved security review before production access.
              </li>
            </ul>
            <div className="info-box">
              Authentication, retention limits, rate limits and sync behavior
              must be verified when this connector is implemented.
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
export function SettingsPage() {
  const { state, update, notify, serverMode } = useApp();
  const [reset, setReset] = useState(false);
  return (
    <>
      <PageHeading
        eyebrow="YOUR WORKSPACE"
        title="Settings"
        description="A focused workspace today, with room for your team tomorrow."
      />
      <RiskSettings />
      <section className="panel settings-panel">
        <SectionTitle
          title="Workspace profile"
          subtitle={
            serverMode
              ? "Stored in your private workspace database."
              : "These preferences are stored only in this browser."
          }
        />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            update((s) => ({
              ...s,
              settings: {
                name: String(d.get("name")),
                workspace: String(d.get("workspace")),
              },
            }));
            notify("Workspace preferences saved.");
          }}
        >
          <div className="form-grid">
            <Field label="Your name">
              <input
                required
                name="name"
                defaultValue={state.settings.name}
                maxLength={50}
              />
            </Field>
            <Field label="Workspace name">
              <input
                required
                name="workspace"
                defaultValue={state.settings.workspace}
                maxLength={50}
              />
            </Field>
          </div>
          <button className="btn primary">Save preferences</button>
        </form>
      </section>
      <section className="panel settings-panel">
        <SectionTitle
          title={serverMode ? "Workspace boundaries" : "Prototype boundaries"}
        />
        <div className="settings-row">
          <div>
            <strong>AI workflows</strong>
            <p>
              {serverMode
                ? "To-do generation uses an approved model when configured. Discovery and document generation remain labeled simulations."
                : "Deterministic simulations. No model API configured."}
            </p>
          </div>
          <Badge>{serverMode ? "Approval gated" : "Simulated"}</Badge>
        </div>
        <div className="settings-row">
          <div>
            <strong>Storage</strong>
            <p>
              {serverMode
                ? "PostgreSQL stores Product OS work. Accepted tasks and their status remain in Notion."
                : "Browser localStorage. No database, authentication or cross-device sync."}
            </p>
          </div>
          <Badge>{serverMode ? "Private server" : "Local only"}</Badge>
        </div>
        <div className="settings-row">
          <div>
            <strong>Source systems</strong>
            <p>
              {serverMode
                ? "Manage approved accounts in Integrations. Every Notion write requires a preview and explicit approval."
                : "Fictional records. No external read or write access."}
            </p>
          </div>
          <Badge>{serverMode ? "Reviewed access" : "Disconnected"}</Badge>
        </div>
        <div className="settings-row">
          <div>
            <strong>Timezone</strong>
            <p>Africa/Cairo</p>
          </div>
          <span>Workspace dates</span>
        </div>
      </section>
      {!serverMode && (
        <section className="panel settings-panel">
          <SectionTitle
            title="Demo data"
            subtitle="Resetting replaces your local prototype edits with the original synthetic examples."
          />
          <button className="btn danger" onClick={() => setReset(true)}>
            Reset demo workspace
          </button>
        </section>
      )}
      {serverMode && (
        <form action="/api/auth/logout" method="post">
          <button className="btn">Sign out</button>
        </form>
      )}
      <Modal
        open={reset}
        onClose={() => setReset(false)}
        title="Reset this demo workspace?"
        description="This will remove your locally created features, edits, approvals and review history."
      >
        <div className="modal-actions">
          <button className="btn" onClick={() => setReset(false)}>
            Keep my changes
          </button>
          <button
            className="btn danger"
            onClick={() => {
              update(() => createSeed());
              setReset(false);
              notify("Demo workspace reset.");
            }}
          >
            Reset demo data
          </button>
        </div>
      </Modal>
    </>
  );
}
