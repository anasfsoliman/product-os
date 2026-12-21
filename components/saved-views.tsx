"use client";
import { useEffect, useState } from "react";

type SavedView = { id: string; name: string; query_string: string };

async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch("/api/os/" + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "operation_failed");
  return data;
}

// PM-specific saved views (PRD §12): save the current filter/search query
// string under a name, then jump back to it later from a plain link. The
// server (server/saved-views.ts) is the real enforcement point for "PM-only" —
// this component is only ever rendered once the page itself has already
// confirmed the viewer is a PM/admin member of the workspace being shown,
// same convention every other role-gated widget here follows.
export default function SavedViews({
  workspaceId,
  page,
  basePath,
  currentQueryString,
}: {
  workspaceId: string;
  page: "backlog" | "projects" | "roadmap";
  basePath: string;
  currentQueryString: string;
}) {
  const [views, setViews] = useState<SavedView[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function load() {
    api<SavedView[]>(`workspace/saved-views?workspaceId=${workspaceId}&page=${page}`)
      .then(setViews)
      .catch(() => setViews([]));
  }
  useEffect(load, [workspaceId, page]);

  async function save() {
    const name = window.prompt("Save current filters as:");
    if (!name) return;
    setSaving(true);
    setError("");
    try {
      await api("workspace/saved-views", {
        method: "POST",
        body: JSON.stringify({ workspaceId, page, name, queryString: currentQueryString }),
      });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "operation_failed");
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    setError("");
    try {
      await api("workspace/saved-views/remove", {
        method: "POST",
        body: JSON.stringify({ workspaceId, id }),
      });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "operation_failed");
    }
  }

  return (
    <div className="segmented" style={{ flexWrap: "wrap" }}>
      {views.map((v) => (
        <span key={v.id} style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
          <a href={`${basePath}?${v.query_string}`}>{v.name}</a>
          <button
            type="button"
            onClick={() => remove(v.id)}
            aria-label={`Remove saved view ${v.name}`}
          >
            ✕
          </button>
        </span>
      ))}
      <button type="button" onClick={save} disabled={saving}>
        {saving ? "Saving…" : "Save current view"}
      </button>
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
