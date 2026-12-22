"use client";
import { useEffect, useState } from "react";
import { PageHeading, Badge } from "./shared";
import ProposeRecord from "./propose-record";
import ManageRecord from "./manage-record";
import EditRecord from "./edit-record";
import WorkspaceNav from "./workspace-nav";

type Proposal = {
  id: string;
  action_type: string;
  target_table: string;
  target_id: string | null;
  current_value: Record<string, unknown>;
  proposed_value: Record<string, unknown>;
  public_fields_affected: string[];
  evidence: { sourceRecordId?: string; url?: string; date?: string }[];
  status: string;
  created_at: string;
};

async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch("/api/os/" + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "operation_failed");
  return data;
}

const LIFECYCLE_ACTION_TYPES = new Set(["record.archive", "record.delete", "record.merge"]);

// Archive/delete/merge proposals have no field diff (see server/approval-
// engine.ts's createLifecycleProposal) — proposed_value is the action payload
// itself, not changed columns, so it reads better as a sentence than as a
// current/proposed table.
function LifecycleSummary({ proposed }: { proposed: Record<string, unknown> }) {
  if (proposed.action === "merge")
    return (
      <p>
        Merge this record (<code>{String(proposed.sourceId)}</code>) into the
        record this proposal targets, keeping both records' history and
        moving every link onto the survivor.
      </p>
    );
  return (
    <p>
      {proposed.action === "archive" ? "Archive" : "Delete"} this record (hides
      it from public views and lists; nothing is actually removed from the
      database).
    </p>
  );
}

function Diff({ current, proposed }: { current: Record<string, unknown>; proposed: Record<string, unknown> }) {
  const keys = [...new Set([...Object.keys(current), ...Object.keys(proposed)])];
  return (
    <table className="portfolio-table">
      <thead>
        <tr>
          <th>Field</th>
          <th>Current</th>
          <th>Proposed</th>
        </tr>
      </thead>
      <tbody>
        {keys.map((k) => (
          <tr key={k}>
            <td>{k}</td>
            <td>{JSON.stringify(current[k])}</td>
            <td>
              <strong>{JSON.stringify(proposed[k])}</strong>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function ApprovalInbox({ workspaceId }: { workspaceId: string }) {
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [fetching, setFetching] = useState(false);
  const [fetchSummary, setFetchSummary] = useState<
    { provider: string; status: string; detail: string }[] | null
  >(null);

  async function load() {
    const rows = await api<Proposal[]>(
      `workspace-proposals?workspaceId=${workspaceId}&status=pending`,
    );
    setProposals(rows);
    setSelected(new Set());
  }
  useEffect(() => {
    load();
  }, []);

  async function approve(id: string, editedFields?: Record<string, unknown>) {
    setError("");
    try {
      await api("workspace-proposals/approve", {
        method: "POST",
        body: JSON.stringify({ proposalId: id, workspaceId, editedFields }),
      });
      setEditing(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "operation_failed");
    }
  }

  async function dismiss(id: string) {
    setError("");
    try {
      await api("workspace-proposals/dismiss", {
        method: "POST",
        body: JSON.stringify({ proposalId: id, workspaceId }),
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "operation_failed");
    }
  }

  async function batchApprove() {
    setError("");
    try {
      await api("workspace-proposals/batch-approve", {
        method: "POST",
        body: JSON.stringify({ workspaceId, proposalIds: [...selected] }),
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "operation_failed");
    }
  }

  async function fetchAll() {
    setError("");
    setFetching(true);
    setFetchSummary(null);
    try {
      const summary = await api<{ provider: string; status: string; detail: string }[]>(
        "fetch-all",
        { method: "POST", body: JSON.stringify({ workspaceId }) },
      );
      setFetchSummary(summary);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "operation_failed");
    } finally {
      setFetching(false);
    }
  }

  function toggle(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const grouped = proposals.reduce<Record<string, Proposal[]>>((acc, p) => {
    (acc[p.target_table] ||= []).push(p);
    return acc;
  }, {});

  return (
    <main className="panel">
      <WorkspaceNav current="approvals" showPrivate />
      <PageHeading
        eyebrow="Approvals"
        title="Approval inbox"
        action={
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn" disabled={fetching} onClick={fetchAll}>
              {fetching ? "Fetching…" : "Fetch all sources"}
            </button>
            <button className="btn primary" disabled={!selected.size} onClick={batchApprove}>
              Approve selected ({selected.size})
            </button>
          </div>
        }
      />
      {error && <div role="alert">{error}</div>}
      <div style={{ display: "flex", gap: 8 }}>
        <ProposeRecord workspaceId={workspaceId} onCreated={load} />
        <EditRecord workspaceId={workspaceId} onChanged={load} />
        <ManageRecord workspaceId={workspaceId} onChanged={load} />
      </div>
      {fetchSummary && (
        <ul>
          {fetchSummary.map((s, i) => (
            <li key={i}>
              <Badge
                tone={
                  s.status === "succeeded"
                    ? "green"
                    : s.status === "failed"
                      ? "red"
                      : s.status === "partial"
                        ? "amber"
                        : "neutral"
                }
              >
                {s.provider}: {s.status}
              </Badge>{" "}
              {s.detail}
            </li>
          ))}
        </ul>
      )}
      {!proposals.length && <p>Nothing pending review.</p>}
      {Object.entries(grouped).map(([table, rows]) => (
        <section key={table}>
          <h2>{table.replace(/_/g, " ")}</h2>
          {rows.map((p) => (
            <div key={p.id} className="request-card wide">
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.has(p.id)}
                    onChange={() => toggle(p.id)}
                  />{" "}
                  <strong>{p.action_type}</strong>
                </label>
                <div style={{ display: "flex", gap: 8 }}>
                  {p.target_id === null && <Badge tone="green">new record</Badge>}
                  {!!p.public_fields_affected.length && (
                    <Badge tone="amber">affects public fields</Badge>
                  )}
                </div>
              </div>
              {LIFECYCLE_ACTION_TYPES.has(p.action_type) ? (
                <LifecycleSummary proposed={p.proposed_value} />
              ) : (
                <Diff current={p.current_value} proposed={p.proposed_value} />
              )}
              {!!p.evidence.length && (
                <p>
                  Evidence:{" "}
                  {p.evidence.map((e, i) => (
                    <span key={i}>
                      {e.url ? <a href={e.url}>{e.date || e.url}</a> : e.date || "source"}
                      {i < p.evidence.length - 1 ? ", " : ""}
                    </span>
                  ))}
                </p>
              )}
              {editing === p.id ? (
                <div>
                  <textarea
                    rows={4}
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                  />
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      className="btn primary"
                      onClick={() => {
                        try {
                          approve(p.id, JSON.parse(editText));
                        } catch {
                          setError("Edited content must be valid JSON.");
                        }
                      }}
                    >
                      Save edit and approve
                    </button>
                    <button className="btn" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="btn primary" onClick={() => approve(p.id)}>
                    Approve
                  </button>
                  {!LIFECYCLE_ACTION_TYPES.has(p.action_type) && (
                    <button
                      className="btn"
                      onClick={() => {
                        setEditing(p.id);
                        setEditText(JSON.stringify(p.proposed_value, null, 2));
                      }}
                    >
                      Edit then approve
                    </button>
                  )}
                  <button className="btn" onClick={() => dismiss(p.id)}>
                    Dismiss
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
      ))}
    </main>
  );
}
