"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal, Field, PageHeading, Badge } from "./shared";
import {
  groupByStatus,
  groupByTimeline,
  chunk,
  type ResolvedAlignmentItem,
} from "@/lib/alignment-resolve";

type MeetingType = { id: string; name: string; slug: string; is_public: boolean };
type Team = { id: string; name: string; display_order: number };
type Meeting = { id: string; status: "draft" | "presented"; meeting_date: string | null; version: number };
type ResolvedItemWithTeam = ResolvedAlignmentItem & { teamId: string };

async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch("/api/os/" + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "operation_failed");
  return data;
}

function monthKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}
function monthLabel(key: string) {
  return new Date(key + "T12:00:00Z").toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default function AlignmentWorkspace({ workspaceId }: { workspaceId: string }) {
  const [teams, setTeams] = useState<Team[]>([]);
  const [meetingTypes, setMeetingTypes] = useState<MeetingType[]>([]);
  const [meetingTypeId, setMeetingTypeId] = useState<string>("");
  const [month, setMonth] = useState(() => monthKey(new Date()));
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [items, setItems] = useState<ResolvedItemWithTeam[]>([]);
  const [mode, setMode] = useState<"prepare" | "present">("prepare");
  const [addingTeamId, setAddingTeamId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api(`alignments/teams?workspaceId=${workspaceId}`).then(setTeams).catch(() => {});
    api(`alignments/meeting-types?workspaceId=${workspaceId}`).then((rows) => {
      setMeetingTypes(rows);
      if (rows.length && !meetingTypeId) setMeetingTypeId(rows[0].id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);

  const loadMeeting = useCallback(async () => {
    if (!meetingTypeId) return;
    try {
      const m = await api<Meeting>("alignments/meetings", {
        method: "POST",
        body: JSON.stringify({
          workspaceId,
          meetingTypeId,
          title: monthLabel(month),
          meetingMonth: month,
        }),
      });
      setMeeting(m);
      const resolved = await api<ResolvedItemWithTeam[]>(
        `alignments/items?meetingId=${m.id}`,
      );
      setItems(resolved);
    } catch (e) {
      setError(e instanceof Error ? e.message : "operation_failed");
    }
  }, [meetingTypeId, month, workspaceId]);

  useEffect(() => {
    loadMeeting();
  }, [loadMeeting]);

  async function createMeetingType() {
    const name = prompt("Meeting type name (e.g. Product Team Alignment)");
    if (!name) return;
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    const created = await api<{ id: string }>("alignments/meeting-types", {
      method: "POST",
      body: JSON.stringify({ workspaceId, name, slug, isPublic: false }),
    });
    const rows = await api<MeetingType[]>(`alignments/meeting-types?workspaceId=${workspaceId}`);
    setMeetingTypes(rows);
    setMeetingTypeId(created.id);
  }

  async function addItem(teamId: string, form: FormData) {
    await api("alignments/items", {
      method: "POST",
      body: JSON.stringify({
        meetingId: meeting!.id,
        teamId,
        titleOverride: String(form.get("title") || "") || null,
        descriptionOverride: String(form.get("description") || "") || null,
        statusLabelOverride: String(form.get("status") || "") || null,
      }),
    });
    setAddingTeamId(null);
    await loadMeeting();
  }

  async function removeItem(itemId: string) {
    await api("alignments/items/remove", { method: "POST", body: JSON.stringify({ itemId }) });
    await loadMeeting();
  }

  async function present() {
    if (!meeting) return;
    if (!confirm("Mark as presented? This saves an immutable snapshot of the current content."))
      return;
    await api("alignments/present", { method: "POST", body: JSON.stringify({ meetingId: meeting.id }) });
    await loadMeeting();
    setMode("present");
  }

  if (mode === "present" && meeting) {
    return (
      <PresentMode
        items={items}
        onExit={() => setMode("prepare")}
      />
    );
  }

  return (
    <main className="panel">
      <PageHeading
        eyebrow="Alignments"
        title={
          meetingTypes.find((t) => t.id === meetingTypeId)?.name || "Prepare alignment"
        }
        action={
          <div style={{ display: "flex", gap: 8 }}>
            <select value={meetingTypeId} onChange={(e) => setMeetingTypeId(e.target.value)}>
              {meetingTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button className="btn" onClick={createMeetingType}>
              New meeting type
            </button>
          </div>
        }
      />
      {error && <div role="alert">{error}</div>}
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button
          className="btn"
          onClick={() => {
            const d = new Date(month + "T12:00:00Z");
            d.setUTCMonth(d.getUTCMonth() - 1);
            setMonth(monthKey(d));
          }}
        >
          ← Previous month
        </button>
        <strong>{monthLabel(month)}</strong>
        <button
          className="btn"
          onClick={() => {
            const d = new Date(month + "T12:00:00Z");
            d.setUTCMonth(d.getUTCMonth() + 1);
            setMonth(monthKey(d));
          }}
        >
          Next month →
        </button>
        {meeting?.status === "presented" && <Badge tone="green">Presented</Badge>}
        {meeting && (
          <button className="btn primary" onClick={present}>
            Mark as presented
          </button>
        )}
        {meeting?.status === "presented" && (
          <button className="btn" onClick={() => setMode("present")}>
            View present mode
          </button>
        )}
      </div>

      <div className="alignment-board" style={{ display: "flex", gap: 16, marginTop: 16 }}>
        {teams.map((team) => {
          const teamItems = items.filter((i) => i.teamId === team.id);
          return (
            <div key={team.id} style={{ flex: 1, minWidth: 260 }} className="panel">
              <h3>
                {team.name} <small>({teamItems.length})</small>
              </h3>
              {teamItems.map((item) => (
                <div key={item.id} className="request-card">
                  <strong>{item.title}</strong>
                  <p>{item.description}</p>
                  <span className="segmented">{item.statusLabel}</span>
                  <button className="icon-btn" onClick={() => removeItem(item.id)} aria-label="Remove">
                    ✕
                  </button>
                </div>
              ))}
              <button className="btn" onClick={() => setAddingTeamId(team.id)}>
                + Add highlight
              </button>
            </div>
          );
        })}
      </div>

      <Modal
        open={!!addingTeamId}
        onClose={() => setAddingTeamId(null)}
        title="Add highlight"
        description="Direct PM add — no approval needed."
      >
        <form
          className="form-grid"
          onSubmit={(e) => {
            e.preventDefault();
            addItem(addingTeamId!, new FormData(e.currentTarget));
          }}
        >
          <Field label="Title">
            <input name="title" required />
          </Field>
          <Field label="Description">
            <textarea name="description" rows={3} />
          </Field>
          <Field label="Status label">
            <input name="status" placeholder="e.g. In development" />
          </Field>
          <button className="btn primary" type="submit">
            Add
          </button>
        </form>
      </Modal>
    </main>
  );
}

const ROW_HEIGHT_PX = 88;

function PresentMode({
  items,
  onExit,
}: {
  items: ResolvedItemWithTeam[];
  onExit: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [capacity, setCapacity] = useState(6);
  const [pageIndex, setPageIndex] = useState(0);
  const [section, setSection] = useState<"status" | "timeline">("status");

  useEffect(() => {
    const measure = () => {
      const h = containerRef.current?.clientHeight || 600;
      setCapacity(Math.max(3, Math.floor(h / ROW_HEIGHT_PX)));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const statusGroups = useMemo(() => groupByStatus(items), [items]);
  const timeline = useMemo(() => groupByTimeline(items), [items]);

  // Each status group becomes one or more capacity-sized pages; a group never
  // shrinks or clips — it just spans more pages.
  const statusPages = useMemo(
    () =>
      statusGroups.flatMap((g) =>
        chunk(g.items, capacity).map((rows, i, all) => ({
          status: g.status,
          rows,
          part: all.length > 1 ? `(${i + 1}/${all.length})` : "",
        })),
      ),
    [statusGroups, capacity],
  );
  const totalPages = statusPages.length + 1; // +1 for the timeline page

  const goNext = useCallback(
    () => setPageIndex((p) => Math.min(totalPages - 1, p + 1)),
    [totalPages],
  );
  const goPrev = useCallback(() => setPageIndex((p) => Math.max(0, p - 1)), []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "ArrowRight" || e.key === " ") goNext();
      else if (e.key === "ArrowLeft") goPrev();
      else if (e.key === "Home") setPageIndex(0);
      else if (e.key === "End") setPageIndex(totalPages - 1);
      else if (e.key === "Escape") onExit();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goNext, goPrev, totalPages, onExit]);

  const isTimelinePage = pageIndex === statusPages.length;
  const page = statusPages[pageIndex];

  return (
    <main className="panel" ref={containerRef} style={{ minHeight: "80vh" }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <strong>Present mode</strong>
        <span>
          Page {pageIndex + 1} of {totalPages}
        </span>
        <button className="btn" onClick={onExit}>
          Exit (Esc)
        </button>
      </div>

      {!isTimelinePage && page && (
        <section>
          <h2>
            {page.status} {page.part} <small>({page.rows.length})</small>
          </h2>
          {page.rows.map((item) => (
            <div key={item.id} className="request-card wide">
              <strong>{item.title}</strong>
              <p>{item.description}</p>
            </div>
          ))}
        </section>
      )}

      {isTimelinePage && (
        <section>
          <h2>Timeline</h2>
          {(["early", "mid", "late", "undated"] as const).map((bucket) => (
            <div key={bucket}>
              <h3 style={{ textTransform: "capitalize" }}>{bucket}</h3>
              {timeline[bucket].length ? (
                <ul>
                  {timeline[bucket].map((item) => (
                    <li key={item.id}>
                      {item.title} — {item.confirmedDate || "undated"}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Nothing in this window.</p>
              )}
            </div>
          ))}
        </section>
      )}

      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <button className="btn" onClick={goPrev} disabled={pageIndex === 0}>
          ← Previous
        </button>
        <button className="btn" onClick={goNext} disabled={pageIndex === totalPages - 1}>
          Next →
        </button>
      </div>
    </main>
  );
}
