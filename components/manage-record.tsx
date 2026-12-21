"use client";
import { useEffect, useState } from "react";
import { Field } from "./shared";

type EntityTable = "backlog_requests" | "roadmap_features" | "projects" | "project_tasks";
type Action = "archive" | "delete" | "merge";
type Record_ = { id: string; label: string };

const ENTITY_LABEL: Record<EntityTable, string> = {
  backlog_requests: "Backlog request",
  roadmap_features: "Roadmap feature",
  projects: "Project",
  project_tasks: "Project task",
};
// project_tasks moves with its project instead of being independently
// mergeable — mirrors MERGEABLE_ENTITY_TABLE in lib/proposal-types.ts.
const MERGEABLE: EntityTable[] = ["backlog_requests", "roadmap_features", "projects"];

async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch("/api/os/" + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "operation_failed");
  return data;
}

// Archive/delete act on the selected record directly (targetId = that record).
// Merge keeps the "survivor" record and folds the selected one into it, so the
// proposal's targetId is the survivor and its sourceId is the one disappearing
// — see server/approval-engine.ts's createLifecycleProposal/executeMerge.
export default function ManageRecord({
  workspaceId,
  onChanged,
}: {
  workspaceId: string;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [entityTable, setEntityTable] = useState<EntityTable>("roadmap_features");
  const [records, setRecords] = useState<Record_[]>([]);
  const [recordId, setRecordId] = useState("");
  const [action, setAction] = useState<Action>("archive");
  const [survivorId, setSurvivorId] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setRecordId("");
    setSurvivorId("");
    api<Record_[]>(`workspace/records?workspaceId=${workspaceId}&entityTable=${entityTable}`)
      .then(setRecords)
      .catch(() => setRecords([]));
  }, [entityTable, workspaceId, open]);

  useEffect(() => {
    if (action === "merge" && !MERGEABLE.includes(entityTable)) setAction("archive");
  }, [entityTable, action]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const actionType =
        action === "archive" ? "record.archive" : action === "delete" ? "record.delete" : "record.merge";
      const change =
        action === "merge"
          ? { action: "merge" as const, entityTable, sourceId: recordId }
          : { action, entityTable };
      await api("workspace-proposals", {
        method: "POST",
        body: JSON.stringify({
          workspaceId,
          actionType,
          targetId: action === "merge" ? survivorId : recordId,
          targetVersion: null,
          change,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      setOpen(false);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "operation_failed");
    } finally {
      setSubmitting(false);
    }
  }

  if (!open)
    return (
      <button className="btn" onClick={() => setOpen(true)}>
        Archive, delete or merge a record
      </button>
    );

  return (
    <div className="request-card wide">
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <strong>Archive, delete or merge a record</strong>
        <button className="btn" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {error && <div role="alert">{error}</div>}
      <form className="form-grid" onSubmit={submit}>
        <Field label="Record type">
          <select value={entityTable} onChange={(e) => setEntityTable(e.target.value as EntityTable)}>
            {(Object.keys(ENTITY_LABEL) as EntityTable[]).map((t) => (
              <option key={t} value={t}>
                {ENTITY_LABEL[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Record">
          <select value={recordId} onChange={(e) => setRecordId(e.target.value)} required>
            <option value="" disabled>
              Select a record…
            </option>
            {records.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Action">
          <select value={action} onChange={(e) => setAction(e.target.value as Action)}>
            <option value="archive">Archive</option>
            <option value="delete">Delete</option>
            {MERGEABLE.includes(entityTable) && <option value="merge">Merge into another record</option>}
          </select>
        </Field>
        {action === "merge" && (
          <Field label="Merge into (the record that survives)">
            <select value={survivorId} onChange={(e) => setSurvivorId(e.target.value)} required>
              <option value="" disabled>
                Select the surviving record…
              </option>
              {records
                .filter((r) => r.id !== recordId)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
            </select>
          </Field>
        )}
        <button className="btn primary" type="submit" disabled={submitting || !recordId}>
          {submitting ? "Submitting…" : "Submit for approval"}
        </button>
      </form>
      <p>
        Archiving and deleting are both reversible at the data level (nothing is
        actually removed) — they only hide a record from public views and lists.
        Merging keeps both records' history but moves every link (requests,
        features, projects, tasks, linked GitHub stories) onto the surviving
        record.
      </p>
    </div>
  );
}
