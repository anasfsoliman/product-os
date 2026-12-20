"use client";
import { useState } from "react";
import { Field } from "./shared";

const TEAMS = ["Product", "Engineering", "Design", "Acquisition", "Partnerships", "Operations"];

type Confirmation = { reference: string; backlogUrl: string; category: string };

export default function RequestForm() {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    const form = new FormData(e.currentTarget);
    const links = String(form.get("links") || "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    const payload = {
      requesterName: String(form.get("requesterName") || ""),
      requestingTeam: String(form.get("requestingTeam") || ""),
      title: String(form.get("title") || ""),
      problem: String(form.get("problem") || ""),
      expectedOutcome: String(form.get("expectedOutcome") || ""),
      clientOrBrand: String(form.get("clientOrBrand") || "") || undefined,
      requestedDeadline: String(form.get("requestedDeadline") || "") || undefined,
      deadlineReason: String(form.get("deadlineReason") || "") || undefined,
      links: links.length ? links : undefined,
      website: String(form.get("website") || ""),
    };
    try {
      const res = await fetch("/api/public/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "operation_failed");
      setConfirmation(data);
    } catch {
      setError(
        "This request could not be submitted. Check the required fields and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (confirmation)
    return (
      <div className="panel">
        <h1>Request received</h1>
        <p>
          Reference <strong>{confirmation.reference}</strong>. Your request is
          now visible in the public backlog as Pending alignment.
        </p>
        <a className="btn primary" href={confirmation.backlogUrl}>
          View in backlog
        </a>
      </div>
    );

  return (
    <form className="panel form-grid" onSubmit={onSubmit}>
      <h1>Submit a product request</h1>
      <p>
        No account needed. A PM will reach out to align on scope before this
        enters the product backlog.
      </p>
      {error && <div role="alert">{error}</div>}
      <input
        type="text"
        name="website"
        autoComplete="off"
        tabIndex={-1}
        aria-hidden="true"
        style={{ position: "absolute", left: "-9999px" }}
      />
      <Field label="Your name">
        <input name="requesterName" required maxLength={120} />
      </Field>
      <Field label="Requesting team">
        <input name="requestingTeam" required maxLength={120} list="teams" />
        <datalist id="teams">
          {TEAMS.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </Field>
      <Field label="Request title">
        <input name="title" required minLength={3} maxLength={140} />
      </Field>
      <Field label="Problem or need">
        <textarea name="problem" required minLength={10} maxLength={4000} rows={4} />
      </Field>
      <Field label="Expected outcome">
        <textarea
          name="expectedOutcome"
          required
          minLength={10}
          maxLength={4000}
          rows={3}
        />
      </Field>
      <Field label="Client or brand (optional)">
        <input name="clientOrBrand" maxLength={120} />
      </Field>
      <Field label="Requested deadline (optional)">
        <input type="date" name="requestedDeadline" />
      </Field>
      <Field label="Reason for deadline (optional)">
        <textarea name="deadlineReason" maxLength={1000} rows={2} />
      </Field>
      <Field label="Supporting links (optional, one per line)">
        <textarea name="links" rows={2} placeholder="https://..." />
      </Field>
      <button className="btn primary" type="submit" disabled={submitting}>
        {submitting ? "Submitting…" : "Submit request"}
      </button>
    </form>
  );
}
