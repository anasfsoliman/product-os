"use client";
import { useEffect, useState } from "react";
import { Field } from "./shared";

type Kind = "feature" | "project" | "task";

async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch("/api/os/" + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "operation_failed");
  return data;
}

function str(form: FormData, key: string) {
  const v = String(form.get(key) || "").trim();
  return v || undefined;
}

// Builds the same { entityType, change } shape server/approval-engine.ts's
// createRecordProposal expects — a brand-new record has no existing target,
// so this always submits with targetId: null, not a field-change diff.
function buildCreate(kind: Kind, form: FormData) {
  if (kind === "feature") {
    const fields: Record<string, unknown> = { name: str(form, "name") };
    const description = str(form, "description");
    const priority = str(form, "priority");
    const targetDate = str(form, "targetDate");
    if (description) fields.description = description;
    if (priority) fields.priority = priority;
    if (targetDate) fields.targetDate = targetDate;
    return { actionType: "feature.create", entityTable: "roadmap_features", fields };
  }
  if (kind === "project") {
    const fields: Record<string, unknown> = {
      name: str(form, "name"),
      kind: str(form, "projectKind") || "account_opportunity",
    };
    const accountOrPartner = str(form, "accountOrPartner");
    const publicDescription = str(form, "publicDescription");
    const targetDateStart = str(form, "targetDateStart");
    const targetDateEnd = str(form, "targetDateEnd");
    if (accountOrPartner) fields.accountOrPartner = accountOrPartner;
    if (publicDescription) fields.publicDescription = publicDescription;
    if (targetDateStart) fields.targetDateStart = targetDateStart;
    if (targetDateEnd) fields.targetDateEnd = targetDateEnd;
    return { actionType: "project.create", entityTable: "projects", fields };
  }
  const fields: Record<string, unknown> = {
    projectId: str(form, "projectId"),
    title: str(form, "title"),
  };
  const description = str(form, "description");
  const dueDate = str(form, "dueDate");
  if (description) fields.description = description;
  if (dueDate) fields.dueDate = dueDate;
  return { actionType: "project.task.create_assign_change", entityTable: "project_tasks", fields };
}

// Proposer-side counterpart to ApprovalInbox's approver-side diff view: any
// workspace member can submit one of these, but (like every other approval-
// gated action) it only becomes a real record once a PM approves it there.
export default function ProposeRecord({
  workspaceId,
  onCreated,
}: {
  workspaceId: string;
  onCreated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("feature");
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (kind !== "task") return;
    api<{ id: string; name: string }[]>(`workspace/projects?workspaceId=${workspaceId}`)
      .then(setProjects)
      .catch(() => setProjects([]));
  }, [kind, workspaceId]);

  async function submit(form: FormData, resetForm: () => void) {
    setError("");
    setSubmitting(true);
    try {
      const { actionType, entityTable, fields } = buildCreate(kind, form);
      await api("workspace-proposals", {
        method: "POST",
        body: JSON.stringify({
          workspaceId,
          actionType,
          targetId: null,
          targetVersion: null,
          change: { entityTable, fields },
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      resetForm();
      setOpen(false);
      onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "operation_failed");
    } finally {
      setSubmitting(false);
    }
  }

  if (!open)
    return (
      <button className="btn" onClick={() => setOpen(true)}>
        Propose new record
      </button>
    );

  return (
    <div className="request-card wide">
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <strong>Propose new record</strong>
        <button className="btn" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {error && <div role="alert">{error}</div>}
      <Field label="Record type">
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          <option value="feature">Roadmap feature</option>
          <option value="project">Project</option>
          <option value="task">Project task</option>
        </select>
      </Field>
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          submit(form, () => e.currentTarget.reset());
        }}
      >
        {kind === "feature" && (
          <>
            <Field label="Name">
              <input name="name" required maxLength={300} />
            </Field>
            <Field label="Description">
              <textarea name="description" rows={3} maxLength={4000} />
            </Field>
            <Field label="Priority">
              <input name="priority" maxLength={60} />
            </Field>
            <Field label="Target date">
              <input type="date" name="targetDate" />
            </Field>
          </>
        )}
        {kind === "project" && (
          <>
            <Field label="Name">
              <input name="name" required maxLength={300} />
            </Field>
            <Field label="Kind">
              <select name="projectKind" defaultValue="account_opportunity">
                <option value="account_opportunity">Account opportunity</option>
                <option value="partnership">Partnership</option>
              </select>
            </Field>
            <Field label="Account or partner">
              <input name="accountOrPartner" maxLength={300} />
            </Field>
            <Field label="Public description">
              <textarea name="publicDescription" rows={3} maxLength={4000} />
            </Field>
            <Field label="Target start">
              <input type="date" name="targetDateStart" />
            </Field>
            <Field label="Target end">
              <input type="date" name="targetDateEnd" />
            </Field>
          </>
        )}
        {kind === "task" && (
          <>
            <Field label="Project">
              <select name="projectId" required defaultValue="">
                <option value="" disabled>
                  Select a project…
                </option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Title">
              <input name="title" required maxLength={300} />
            </Field>
            <Field label="Description">
              <textarea name="description" rows={3} maxLength={4000} />
            </Field>
            <Field label="Due date">
              <input type="date" name="dueDate" />
            </Field>
          </>
        )}
        <button className="btn primary" type="submit" disabled={submitting}>
          {submitting ? "Submitting…" : "Submit for approval"}
        </button>
      </form>
    </div>
  );
}
