"use client";
import { useEffect, useState } from "react";
import { GripVertical, RefreshCw, ShieldCheck } from "lucide-react";
import { Modal, Field, PageHeading, Badge, Empty } from "./shared";
import { api } from "./server-client";
import { prioritySorted } from "@/lib/task-priority";
import {
  safeLink,
  type NotionTask,
  type Mapping,
  type StoredSuggestion,
} from "@/lib/integration-types";
const providerInfo = [
  {
    provider: "notion",
    name: "Notion",
    permission:
      "Read selected pages and create/update tasks after explicit approval. No schema modifications.",
  },
  {
    provider: "clickup",
    name: "ClickUp",
    permission:
      "Read assigned work, project context, deadlines and comments. OAuth permissions are broader; the adapter exposes read operations only.",
  },
  {
    provider: "readai",
    name: "Read.ai",
    permission:
      "Read meeting summaries, action items and transcripts. Requires verified OAuth client registration and redirect support.",
  },
  {
    provider: "gmail",
    name: "Gmail",
    permission:
      "gmail.readonly only. Requires company and restricted-scope compliance approval.",
  },
];
export function ConnectedIntegrations({ serverMode }: { serverMode: boolean }) {
  const [connections, setConnections] = useState<any[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(""),
    [confirm, setConfirm] = useState<{
      provider: string;
      action: "connect" | "disconnect";
    } | null>(null),
    [selected, setSelected] = useState<string | null>(null);
  const load = () =>
    serverMode
      ? api("connections")
          .then(setConnections)
          .catch((e) => setError(e.message))
      : Promise.resolve();
  useEffect(() => {
    void load();
  }, [serverMode]);
  const run = async (p: string, action: () => Promise<any>) => {
    setBusy(p);
    setError("");
    try {
      const result = await action();
      if (result?.message) setError(result.message);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  return (
    <>
      <PageHeading
        title="Integrations"
        description="Explicit connections, scoped reads and reviewed Notion writes. GitHub and Discord are excluded."
      />
      <div className="security-callout">
        <ShieldCheck />
        <p>
          {serverMode
            ? "Connections remain unavailable until approved and configured by the administrator."
            : "Demo mode: connector code is prepared, but real accounts cannot be connected here. Configure the protected server environment after approval."}
        </p>
      </div>
      {error && (
        <p role="alert" className="critical-label">
          {error}
        </p>
      )}
      <div className="integration-grid">
        {providerInfo.map((info) => {
          const c = connections.find((x) => x.provider === info.provider);
          return (
            <article className="integration-card" key={info.provider}>
              <h2>{info.name}</h2>
              <Badge>{c?.status || "Not connected"}</Badge>
              <p>{info.permission}</p>
              <p>
                Last sync:{" "}
                {c?.last_sync
                  ? new Date(c.last_sync).toLocaleString()
                  : "Never"}
              </p>
              {c?.last_error && (
                <p className="critical-label">{c.last_error}</p>
              )}
              <div className="inline">
                <button
                  className="btn"
                  disabled={!serverMode || !c?.approved || !!busy}
                  onClick={() =>
                    setConfirm({ provider: info.provider, action: "connect" })
                  }
                >
                  {c?.status === "connected"
                    ? "Reconnect"
                    : "Review connection"}
                </button>
                {c?.status === "connected" && (
                  <>
                    <button
                      className="btn"
                      disabled={!!busy}
                      onClick={() =>
                        run(info.provider, () =>
                          api("sync/" + info.provider, {}),
                        )
                      }
                    >
                      Sync now
                    </button>
                    <button
                      className="btn"
                      onClick={() => setSelected(info.provider)}
                    >
                      Configure scope
                    </button>
                    <button
                      className="btn"
                      onClick={() =>
                        setConfirm({
                          provider: info.provider,
                          action: "disconnect",
                        })
                      }
                    >
                      Disconnect
                    </button>
                  </>
                )}
              </div>
              {!c?.approved && (
                <p className="muted">
                  Awaiting explicit company/account approval and server
                  credentials.
                </p>
              )}
            </article>
          );
        })}
      </div>
      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={
          confirm?.action === "connect"
            ? "Approve account connection"
            : "Disconnect and revoke"
        }
        description="This is an account access change, separate from approving individual Notion writes."
      >
        <p>
          {
            providerInfo.find((p) => p.provider === confirm?.provider)
              ?.permission
          }
        </p>
        <p>
          {confirm?.action === "connect"
            ? "Continue only after company approval. The provider will show its own consent screen."
            : "Stored credentials will be removed. Remote revocation will be attempted where supported; otherwise remove the app in the provider settings."}
        </p>
        <button
          className="btn primary"
          disabled={!!busy}
          onClick={() => {
            if (!confirm) return;
            const c = confirm;
            void run(c.provider, async () => {
              const result = await api(c.action + "/" + c.provider, {
                approved: true,
              });
              setConfirm(null);
              if (result.url) window.location.assign(result.url);
              return result;
            });
          }}
        >
          Approve {confirm?.action}
        </button>
      </Modal>
      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={
          selected === "notion"
            ? "Map existing All Tasks properties"
            : "Configure read scope"
        }
        wide
      >
        {selected === "notion" ? (
          <NotionMapping
            saved={
              connections.find((c) => c.provider === "notion")?.settings
                ?.mapping
            }
            onSaved={() => {
              setSelected(null);
              void load();
            }}
          />
        ) : (
          selected && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const d = new FormData(e.currentTarget);
                const values = Object.fromEntries(d);
                if (selected === "readai")
                  values.lookbackDays = Number(values.lookbackDays) as any;
                if (selected === "clickup")
                  values.includeTeamContext = (d.get("includeTeamContext") ===
                    "on") as any;
                void run(selected, async () => {
                  await api("settings/" + selected, values);
                  setSelected(null);
                });
              }}
            >
              {selected === "gmail" ? (
                <Field label="Relevant Gmail search query">
                  <input
                    required
                    name="query"
                    placeholder="newer_than:14d (project or customer terms)"
                    defaultValue={
                      connections.find((c) => c.provider === selected)?.settings
                        ?.query
                    }
                  />
                </Field>
              ) : selected === "clickup" ? (
                <>
                  <Field label="Authorized ClickUp workspace ID">
                    <input required name="teamId" />
                  </Field>
                  <Field label="Your ClickUp assignee ID">
                    <input required name="assigneeId" />
                  </Field>
                  <label>
                    <input type="checkbox" name="includeTeamContext" /> Include
                    workspace backlog, roadmap and cross-team task context
                    (bounded batch)
                  </label>
                </>
              ) : (
                <Field label="Meeting lookback · days">
                  <input
                    name="lookbackDays"
                    type="number"
                    min="1"
                    max="30"
                    defaultValue="14"
                  />
                </Field>
              )}
              <p>
                Reads are bounded. Any omitted records or failed sources are
                reported during generation.
              </p>
              <button className="btn primary">Save scope</button>
            </form>
          )
        )}
      </Modal>
    </>
  );
}
function NotionMapping({
  saved,
  onSaved,
}: {
  saved?: Mapping;
  onSaved: () => void;
}) {
  const [results, setResults] = useState<any[]>([]),
    [definition, setDefinition] = useState<any>(null),
    [error, setError] = useState(""),
    [statusId, setStatusId] = useState(saved?.status || ""),
    [priorityId, setPriorityId] = useState(saved?.priority || "");
  const properties: any[] = Object.values(definition?.properties || {});
  const options = (id: string) => {
    const p = properties.find((p) => p.id === id);
    return (p?.status || p?.select)?.options || [];
  };
  const field = (
    name: string,
    label: string,
    types: string[],
    required = false,
  ) => (
    <Field label={label}>
      <select
        name={name}
        required={required}
        defaultValue={(saved as any)?.[name] || ""}
        onChange={(e) => {
          if (name === "status") setStatusId(e.target.value);
          if (name === "priority") setPriorityId(e.target.value);
        }}
      >
        <option value="">
          {required ? "Choose existing property" : "Not mapped"}
        </option>
        {properties
          .filter((p) => types.includes(p.type))
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.type})
            </option>
          ))}
      </select>
    </Field>
  );
  return (
    <>
      <p>
        Read the existing schema first. Only compatible properties can be
        mapped. If Due is not a date or no numeric ordering field exists,
        request approval for a schema change in Notion; this app cannot change
        the schema.
      </p>
      <button
        className="btn"
        onClick={() =>
          api("notion/discover")
            .then((r) => {
              setResults(r.results);
              if (r.hasMore)
                setError(
                  "Additional search results exist; choose the exact data source by ID if needed.",
                );
            })
            .catch((e) => setError(e.message))
        }
      >
        Find All Tasks
      </button>
      {results.map((r) => (
        <button
          className="btn small"
          key={r.id}
          onClick={() =>
            api("notion/schema?id=" + r.id)
              .then(setDefinition)
              .catch((e) => setError(e.message))
          }
        >
          {r.name || r.id}
        </button>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const id = String(new FormData(e.currentTarget).get("id"));
          api("notion/schema?id=" + encodeURIComponent(id))
            .then(setDefinition)
            .catch((e) => setError(e.message));
        }}
      >
        <Field label="Existing data-source ID">
          <input required name="id" defaultValue={saved?.dataSourceId} />
        </Field>
        <button className="btn">Inspect schema</button>
      </form>
      {error && (
        <p role="alert" className="critical-label">
          {error}
        </p>
      )}
      {definition && (
        <form
          key={definition.id}
          onSubmit={async (e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            const map: any = { dataSourceId: definition.id };
            for (const name of [
              "title",
              "status",
              "doneStatus",
              "initialStatus",
              "priority",
              "due",
              "order",
              "action",
              "source",
            ])
              if (d.get(name)) map[name] = d.get(name);
            if (map.priority)
              map.priorities = {
                High: d.get("High"),
                Medium: d.get("Medium"),
                Low: d.get("Low"),
              };
            try {
              await api("settings/notion", { mapping: map });
              onSaved();
            } catch (error) {
              setError((error as Error).message);
            }
          }}
        >
          <h3>Existing properties</h3>
          <p>{properties.map((p) => p.name + ": " + p.type).join(" · ")}</p>
          <div className="form-grid">
            {field("title", "Task title", ["title"], true)}
            {field("status", "Task status", ["status", "select"], true)}
            {["initialStatus", "doneStatus"].map((name) => (
              <Field
                label={
                  name === "initialStatus"
                    ? "New-task status"
                    : "Completed status"
                }
                key={name}
              >
                <select
                  name={name}
                  required
                  defaultValue={(saved as any)?.[name] || ""}
                >
                  <option value="">Choose existing option</option>
                  {options(statusId).map((o: any) => (
                    <option key={o.name}>{o.name}</option>
                  ))}
                </select>
              </Field>
            ))}
            {field("priority", "Priority", ["select"])}
            {field("due", "Due date", ["date"])}
            {field("order", "Manual ordering", ["number"])}
            {field("action", "Action / description", ["rich_text"])}
            {field("source", "Source link", ["url"])}
          </div>
          {priorityId &&
            ["High", "Medium", "Low"].map((p) => (
              <Field key={p} label={p + " priority maps to"}>
                <select
                  name={p}
                  required
                  defaultValue={
                    saved?.priorities?.[p as "High" | "Medium" | "Low"] || ""
                  }
                >
                  <option value="">Choose existing option</option>
                  {options(priorityId).map((o: any) => (
                    <option key={o.name}>{o.name}</option>
                  ))}
                </select>
              </Field>
            ))}
          <button className="btn primary">
            Save mapping · no Notion schema changes
          </button>
        </form>
      )}
    </>
  );
}
export function ConnectedTodos({ query }: { query: string }) {
  const [tasks, setTasks] = useState<NotionTask[]>([]),
    [suggestions, setSuggestions] = useState<StoredSuggestion[]>([]),
    [map, setMap] = useState<Mapping | null>(null),
    [definition, setDefinition] = useState<any>(null),
    [synced, setSynced] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [filter, setFilter] = useState("Open"),
    [sort, setSort] = useState("priority"),
    [coverage, setCoverage] = useState<any[]>([]),
    [proposal, setProposal] = useState<any>(null),
    [edit, setEdit] = useState<{
      task?: NotionTask;
      suggestion?: StoredSuggestion;
    } | null>(null),
    [dragged, setDragged] = useState<string | null>(null);
  async function load() {
    const results = await Promise.allSettled([
      api("tasks"),
      api("suggestions"),
    ]);
    if (results[0].status === "fulfilled") {
      const r = results[0].value;
      setTasks(r.tasks);
      setMap(r.mapping);
      setDefinition(r.schema);
      setSynced(r.syncedAt);
    } else {
      setSynced("");
      throw results[0].reason;
    }
    if (results[1].status === "fulfilled") setSuggestions(results[1].value);
    else throw results[1].reason;
  }
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void run(load);
  }, []);
  const propose = async (input: unknown) => {
    setProposal(await api("proposals", input));
    setEdit(null);
  };
  const visible = (sort === "priority" ? prioritySorted(tasks, map?.priorities) : tasks).filter(
    (t) =>
      (filter === "All" ||
        (filter === "Complete" ? t.completed : !t.completed)) &&
      (t.title + " " + t.action).toLowerCase().includes(query.toLowerCase()),
  );
  const reorder = (pageId: string, targetId: string) => {
    if (pageId !== targetId)
      void run(() => propose({ kind: "reorder", pageId, targetId }));
  };
  return (
    <>
      <PageHeading
        title="My To-Dos"
        description="Notion is the source of truth. Changes are proposed first and applied only after your approval."
        action={
          <>
            <button className="btn" disabled={busy} onClick={() => run(load)}>
              <RefreshCw size={14} />
              Sync Notion
            </button>
            <button
              className="btn primary"
              disabled={busy || !synced}
              onClick={() =>
                run(async () => {
                  const r = await api("generate", {});
                  setCoverage(r.coverage);
                  await load();
                })
              }
            >
              Generate My To-Do List
            </button>
          </>
        }
      />
      <p role="status">
        {busy
          ? "Working…"
          : synced
            ? "Last checked " + new Date(synced).toLocaleString()
            : "Notion not checked. Connect and map All Tasks in Integrations."}
      </p>
      {error && (
        <p className="critical-label" role="alert">
          {error}
        </p>
      )}
      {coverage.length > 0 && (
        <section className="panel detail-panel">
          <h3>Source coverage</h3>
          {coverage.map((c) => (
            <p
              key={c.provider}
              className={!c.checked || !c.complete ? "warning-label" : ""}
            >
              {c.provider}:{" "}
              {c.checked
                ? c.complete
                  ? "Checked"
                  : "Partially checked"
                : "Not checked"}{" "}
              — {c.detail}
            </p>
          ))}
        </section>
      )}
      <div className="tabs">
        {["Open", "Complete", "All"].map((x) => (
          <button
            className={filter === x ? "active" : ""}
            key={x}
            onClick={() => setFilter(x)}
          >
            {x}
          </button>
        ))}
      </div>
      <Field label="Task order">
        <select value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="priority">Priority — P1 first</option>
          <option value="manual">Manual order</option>
        </select>
      </Field>
      {sort === "manual" && !map?.order && (
        <p className="warning-label">
          Notion ordering is unavailable until an existing numeric property is
          mapped. No schema changes are performed.
        </p>
      )}
      {map?.order && tasks.some((t) => t.order === null) && (
        <button
          className="btn"
          disabled={busy}
          onClick={() =>
            run(async () => setProposal(await api("initialize-order", {})))
          }
        >
          Review initial ordering in Notion
        </button>
      )}
      <p id="notion-reorder-help">
        {sort === "priority" ? "Sorted by priority, highest first. Unprioritized tasks appear last. Select Manual order to reorder tasks." : "Drag a handle or use Arrow Up/Down to propose a move. Review and approve before the Notion order changes."}
      </p>
      <div className="todo-list">
        {visible.map((t, i) => (
          <article className="todo-card" key={t.id} data-notion-id={t.id}>
            <button
              className="drag-handle"
              disabled={sort !== "manual" || !map?.order || busy || !synced}
              aria-label={"Reorder " + t.title}
              aria-describedby="notion-reorder-help"
              onPointerDown={(e) => {
                if (e.button === 0) {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDragged(t.id);
                }
              }}
              onPointerUp={(e) => {
                const target = document
                  .elementFromPoint(e.clientX, e.clientY)
                  ?.closest("[data-notion-id]")
                  ?.getAttribute("data-notion-id");
                if (dragged === t.id && target) reorder(t.id, target);
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  e.currentTarget.releasePointerCapture(e.pointerId);
                setDragged(null);
              }}
              onPointerCancel={() => setDragged(null)}
              onKeyDown={(e) => {
                if (["ArrowUp", "ArrowDown"].includes(e.key)) {
                  e.preventDefault();
                  const target = visible[i + (e.key === "ArrowUp" ? -1 : 1)];
                  if (target) reorder(t.id, target.id);
                }
              }}
            >
              <GripVertical size={18} />
            </button>
            <div className="todo-main">
              <Badge tone={t.completed ? "green" : "neutral"}>{t.status}</Badge>
              <h3>{t.title}</h3>
              <p>{t.action}</p>
              <p>
                {t.priority || "No priority"} · {t.due || "No due date"}
              </p>
              {safeLink(t.url) && (
                <a href={safeLink(t.url)} target="_blank" rel="noreferrer">
                  Open in Notion
                </a>
              )}
            </div>
            <div className="todo-actions">
              <button
                className="btn small"
                disabled={busy || !synced}
                onClick={() => setEdit({ task: t })}
              >
                Edit
              </button>
              {!t.completed && (
                <button
                  className="btn small"
                  disabled={busy || !synced}
                  onClick={() =>
                    run(() =>
                      propose({
                        kind: "update",
                        pageId: t.id,
                        expectedEditedAt: t.editedAt,
                        patch: { status: map!.doneStatus },
                      }),
                    )
                  }
                >
                  Review completion
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {!visible.length && (
        <Empty
          title="No Notion tasks to display"
          text="Sync your mapped data source or adjust the filter. No local replacement tasks are created."
        />
      )}
      <section className="panel detail-panel">
        <h2>AI suggestions · review required</h2>
        <p>
          Suggestions are stored separately from accepted Notion tasks.
          Generation never writes to Notion.
        </p>
        {suggestions
          .filter((s) => s.status === "suggested")
          .sort(
            (a, b) =>
              ["High", "Medium", "Low"].indexOf(a.priority) -
              ["High", "Medium", "Low"].indexOf(b.priority),
          )
          .map((s) => (
            <article className="risk-finding" key={s.id}>
              <Badge tone="amber">Suggested · {s.priority}</Badge>
              <h3>{s.title}</h3>
              <p>{s.action}</p>
              <p>{s.context}</p>
              <p>
                Requester: {s.requester || "Not established"} ·{" "}
                {s.date || "Unknown date"} · Due: {s.due || "Not stated"}
              </p>
              {s.sources?.map((source) =>
                safeLink(source.url) ? (
                  <a
                    key={source.id}
                    href={safeLink(source.url)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {source.title} ·{" "}
                  </a>
                ) : (
                  <span key={source.id}>{source.title} · </span>
                ),
              )}
              <div className="inline">
                <button
                  className="btn"
                  disabled={busy || !synced}
                  onClick={() => setEdit({ suggestion: s })}
                >
                  {s.existingTaskId ? "Review update" : "Review & accept"}
                </button>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await api("dismiss", { id: s.id });
                      await load();
                    })
                  }
                >
                  Dismiss
                </button>
              </div>
            </article>
          ))}
        <details>
          <summary>Completed review history</summary>
          {suggestions
            .filter((s) => s.status !== "suggested")
            .map((s) => (
              <p key={s.id}>
                {s.title} · {s.status}
              </p>
            ))}
        </details>
      </section>
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title="Review task changes"
        description="This form prepares a preview. Nothing is written to Notion yet."
      >
        {error && (
          <p role="alert" className="critical-label">
            {error}
          </p>
        )}
        {edit && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              const patch: any = { title: String(d.get("title")) };
              for (const key of ["action", "due", "priority", "status"])
                if (d.has(key)) patch[key] = String(d.get(key));
              const suggestion = edit.suggestion;
              const pageId = edit.task?.id || String(d.get("existing") || "");
              void run(() =>
                propose(
                  pageId
                    ? {
                        kind: "update",
                        pageId,
                        expectedEditedAt: tasks.find((t) => t.id === pageId)
                          ?.editedAt,
                        patch,
                        ...(suggestion ? { suggestionId: suggestion.id } : {}),
                      }
                    : { kind: "create", suggestionId: suggestion!.id, patch },
                ),
              );
            }}
          >
            <Field label="Title">
              <input
                required
                name="title"
                defaultValue={edit.task?.title || edit.suggestion?.title}
              />
            </Field>
            {map?.action && (
              <Field label="Required action">
                <textarea
                  name="action"
                  defaultValue={edit.task?.action || edit.suggestion?.action}
                />
              </Field>
            )}
            {map?.due && (
              <Field label="Due date (leave empty if unstated)">
                <input
                  type="date"
                  name="due"
                  defaultValue={(
                    edit.task?.due ||
                    edit.suggestion?.due ||
                    ""
                  ).slice(0, 10)}
                />
              </Field>
            )}
            {map?.priority && (
              <Field label="Priority">
                <select
                  name="priority"
                  defaultValue={
                    edit.suggestion?.priority ||
                    Object.entries(map.priorities || {}).find(
                      ([, v]) => v === edit.task?.priority,
                    )?.[0] ||
                    "Medium"
                  }
                >
                  {["High", "Medium", "Low"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </Field>
            )}
            {edit.task && (
              <Field label="Status">
                <select name="status" defaultValue={edit.task.status}>
                  {Object.values(definition?.properties || {})
                    .filter(
                      (p: any) =>
                        p.id === map?.status || p.name === map?.status,
                    )
                    .flatMap((p: any) => (p.status || p.select).options)
                    .map((o: any) => (
                      <option key={o.name}>{o.name}</option>
                    ))}
                </select>
              </Field>
            )}
            {edit.suggestion && (
              <Field label="Create or update existing task">
                <select
                  name="existing"
                  defaultValue={edit.suggestion.existingTaskId || ""}
                >
                  <option value="">Create a new Notion task</option>
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <button className="btn primary" disabled={busy}>
              Preview proposed changes
            </button>
          </form>
        )}
      </Modal>
      <Modal
        open={!!proposal}
        onClose={() => setProposal(null)}
        title="Approve Notion changes"
        description="Review the exact proposal. Approval is single-use and expires after 15 minutes. External changes cause a conflict instead of a silent overwrite."
        wide
      >
        {error && (
          <p role="alert" className="critical-label">
            {error}
          </p>
        )}
        {proposal && (
          <>
            <p>Operation: {proposal.kind}</p>
            {proposal.before && (
              <>
                <h3>Before</h3>
                <pre className="proposal-preview">
                  {JSON.stringify(proposal.before, null, 2)}
                </pre>
              </>
            )}
            <h3>Proposed changes</h3>
            <pre className="proposal-preview">
              {JSON.stringify(proposal.batch || proposal.changes, null, 2)}
            </pre>
            <div className="inline">
              <button className="btn" onClick={() => setProposal(null)}>
                Cancel
              </button>
              <button
                className="btn primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api("approve", {
                      id: proposal.id,
                      hash: proposal.hash,
                      approved: true,
                    });
                    setProposal(null);
                    await load();
                  })
                }
              >
                Approve and write to Notion
              </button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
