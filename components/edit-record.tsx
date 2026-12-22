"use client";
import { useEffect, useState } from "react";
import { Field } from "./shared";
import { EDIT_ACTIONS, type EditField } from "@/lib/edit-actions";

type EntityTable = "backlog_requests" | "roadmap_features" | "projects" | "project_tasks";
type Record_ = { id: string; label: string };
type Member = { user_id: string; email: string; display_name: string | null };

const ENTITY_LABEL: Record<EntityTable, string> = {
  backlog_requests: "Backlog request",
  roadmap_features: "Roadmap feature",
  projects: "Project",
  project_tasks: "Project task",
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

// Form state is always a string (inputs/selects); normalize() converts back to
// the real value a given field kind needs before it's compared/submitted — an
// empty string means "clear to null" for everything except plain text/textarea
// (which can legitimately be blank) and string-list (which becomes []).
function normalize(kind: EditField["kind"], raw: string): unknown {
  if (kind === "string-list")
    return raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  if (kind === "member" || kind === "date") return raw.trim() === "" ? null : raw;
  return raw;
}

function baselineAsString(kind: EditField["kind"], value: unknown): string {
  if (value === null || value === undefined) return "";
  if (kind === "string-list" && Array.isArray(value)) return value.join(", ");
  return String(value);
}

// Proposer-side counterpart to ApprovalInbox's approver-side diff view, for
// field CHANGES on an existing record (components/propose-record.tsx covers
// brand-new records, components/manage-record.tsx covers archive/delete/
// merge). Any workspace member can submit one of these; only a PM can approve
// it. Only the fields the PM actually touched are sent — the baseline fetched
// from the server is the diff point, never what the form merely displays.
export default function EditRecord({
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
  const [actionType, setActionType] = useState<string>(
    EDIT_ACTIONS.roadmap_features[0].actionType,
  );
  const [members, setMembers] = useState<Member[]>([]);
  const [baseline, setBaseline] = useState<Record<string, unknown> | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const actions = EDIT_ACTIONS[entityTable];
  const action = actions.find((a) => a.actionType === actionType) ?? actions[0];

  useEffect(() => {
    setRecordId("");
    setBaseline(null);
    setActionType(EDIT_ACTIONS[entityTable][0].actionType);
    api<Record_[]>(`workspace/records?workspaceId=${workspaceId}&entityTable=${entityTable}`)
      .then(setRecords)
      .catch(() => setRecords([]));
  }, [entityTable, workspaceId, open]);

  useEffect(() => {
    api<Member[]>(`workspace/members?workspaceId=${workspaceId}`)
      .then(setMembers)
      .catch(() => setMembers([]));
  }, [workspaceId]);

  useEffect(() => {
    if (!recordId) {
      setBaseline(null);
      return;
    }
    setError("");
    api<Record<string, unknown>>(
      `workspace/record?workspaceId=${workspaceId}&entityTable=${entityTable}&id=${recordId}`,
    )
      .then(setBaseline)
      .catch((e) => {
        setBaseline(null);
        setError(e instanceof Error ? e.message : "operation_failed");
      });
  }, [recordId, entityTable, workspaceId]);

  useEffect(() => {
    if (!baseline) {
      setValues({});
      return;
    }
    const next: Record<string, string> = {};
    for (const f of action.fields) next[f.key] = baselineAsString(f.kind, baseline[f.key]);
    setValues(next);
  }, [baseline, action]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!baseline) return;
    setError("");
    const fields: Record<string, unknown> = {};
    for (const f of action.fields) {
      const next = normalize(f.kind, values[f.key] ?? "");
      const prev = f.kind === "string-list" ? (baseline[f.key] ?? []) : (baseline[f.key] ?? null);
      if (JSON.stringify(next) !== JSON.stringify(prev)) fields[f.key] = next;
    }
    if (!Object.keys(fields).length) {
      setError("No changes to submit.");
      return;
    }
    setSubmitting(true);
    try {
      await api("workspace-proposals", {
        method: "POST",
        body: JSON.stringify({
          workspaceId,
          actionType: action.actionType,
          targetId: recordId,
          targetVersion: null,
          change: { entityTable, fields },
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
        Edit a record's fields
      </button>
    );

  return (
    <div className="request-card wide">
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <strong>Edit a record's fields</strong>
        <button className="btn" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {error && <div role="alert">{error}</div>}
      <form className="form-grid" onSubmit={submit}>
        <Field label="Record type">
          <select
            value={entityTable}
            onChange={(e) => setEntityTable(e.target.value as EntityTable)}
          >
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
        <Field label="What to change">
          <select value={actionType} onChange={(e) => setActionType(e.target.value)}>
            {actions.map((a) => (
              <option key={a.actionType} value={a.actionType}>
                {a.label}
              </option>
            ))}
          </select>
        </Field>
        {baseline &&
          action.fields.map((f) => (
            <Field label={f.label} key={f.key}>
              {f.kind === "select" ? (
                <select
                  value={values[f.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                >
                  {f.options!.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              ) : f.kind === "member" ? (
                <select
                  value={values[f.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.display_name || m.email}
                    </option>
                  ))}
                </select>
              ) : f.kind === "date" ? (
                <input
                  type="date"
                  value={values[f.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                />
              ) : f.kind === "textarea" ? (
                <textarea
                  rows={3}
                  value={values[f.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                />
              ) : (
                <input
                  value={values[f.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                />
              )}
            </Field>
          ))}
        <button className="btn primary" type="submit" disabled={submitting || !recordId || !baseline}>
          {submitting ? "Submitting…" : "Submit for approval"}
        </button>
      </form>
      <p>
        Only the fields you actually change are sent. This queues a normal
        approval-gated proposal, identical to one the PM chat or a background
        job would create — it only takes effect once a PM approves it.
      </p>
    </div>
  );
}
