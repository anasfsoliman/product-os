import "server-only";
import { z } from "zod";
import { db, audit } from "./db.ts";
import { requireMember } from "./workspace-auth.ts";
import { resolveDisplayItem, type LinkedRecordSnapshot, type AlignmentItemRow } from "../lib/alignment-resolve.ts";

const DEFAULT_TEAMS = ["Nyx", "Sol", "Astra"];

// Seeds the demo-default team columns once per workspace, never hardcoded into
// UI logic — a PM can rename/add/archive teams afterward via alignment_teams.
export async function ensureDefaultTeams(workspaceId: string) {
  const { rows } = await db().query(
    "SELECT 1 FROM alignment_teams WHERE workspace_id=$1 LIMIT 1",
    [workspaceId],
  );
  if (rows.length) return;
  for (let i = 0; i < DEFAULT_TEAMS.length; i++)
    await db().query(
      "INSERT INTO alignment_teams(workspace_id,name,display_order) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
      [workspaceId, DEFAULT_TEAMS[i], i],
    );
}

export async function listTeams(workspaceId: string) {
  const { rows } = await db().query(
    "SELECT id,name,display_order FROM alignment_teams WHERE workspace_id=$1 AND archived_at IS NULL ORDER BY display_order",
    [workspaceId],
  );
  return rows;
}

const MeetingTypeInput = z
  .object({
    workspaceId: z.string().uuid(),
    name: z.string().min(1).max(120),
    slug: z.string().min(1).max(60).regex(/^[a-z0-9-]+$/),
    description: z.string().max(500).optional(),
    isPublic: z.boolean().default(false),
  })
  .strict();

export async function createMeetingType(user: string, body: unknown) {
  const input = MeetingTypeInput.parse(body);
  await requireMember(user, input.workspaceId, "pm");
  const { rows } = await db().query(
    "INSERT INTO meeting_types(workspace_id,name,slug,description,is_public) VALUES($1,$2,$3,$4,$5) RETURNING id",
    [input.workspaceId, input.name, input.slug, input.description ?? null, input.isPublic],
  );
  return { id: rows[0].id };
}

export async function listMeetingTypes(workspaceId: string) {
  const { rows } = await db().query(
    "SELECT id,name,slug,description,is_public,display_order FROM meeting_types WHERE workspace_id=$1 AND archived_at IS NULL ORDER BY display_order",
    [workspaceId],
  );
  return rows;
}

const MeetingInput = z
  .object({
    workspaceId: z.string().uuid(),
    meetingTypeId: z.string().uuid(),
    title: z.string().min(1).max(200),
    meetingMonth: z.string().regex(/^\d{4}-\d{2}-01$/),
  })
  .strict();

// One meeting per (type, month) — fetching/updating the views performs the
// preparation, so "scheduling a meeting" is just ensuring this row exists, never
// a separate calendar/invitation workflow.
export async function getOrCreateMeeting(user: string, body: unknown) {
  const input = MeetingInput.parse(body);
  await requireMember(user, input.workspaceId, "pm");
  const { rows } = await db().query(
    `INSERT INTO meetings(workspace_id,meeting_type_id,title,meeting_month)
     VALUES($1,$2,$3,$4)
     ON CONFLICT (meeting_type_id,meeting_month) DO UPDATE SET title=meetings.title
     RETURNING id,status,meeting_date,version`,
    [input.workspaceId, input.meetingTypeId, input.title, input.meetingMonth],
  );
  return rows[0];
}

const SetMeetingDateInput = z
  .object({ meetingId: z.string().uuid(), meetingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
  .strict();
export async function setMeetingDate(user: string, body: unknown) {
  const input = SetMeetingDateInput.parse(body);
  const { rows } = await db().query("SELECT workspace_id FROM meetings WHERE id=$1", [
    input.meetingId,
  ]);
  if (!rows.length) throw Error("not_found");
  await requireMember(user, rows[0].workspace_id, "pm");
  await db().query("UPDATE meetings SET meeting_date=$2, updated_at=now() WHERE id=$1", [
    input.meetingId,
    input.meetingDate,
  ]);
  return { saved: true };
}

async function linkedRecordSnapshot(item: any): Promise<LinkedRecordSnapshot> {
  if (item.source_feature_id) {
    const { rows } = await db().query(
      "SELECT name,description,status,confirmed_target_date FROM roadmap_features WHERE id=$1",
      [item.source_feature_id],
    );
    const r = rows[0];
    return r
      ? { title: r.name, description: r.description, status: r.status, confirmedDate: r.confirmed_target_date }
      : null;
  }
  if (item.source_request_id) {
    const { rows } = await db().query(
      "SELECT title,problem,status,confirmed_delivery_date FROM backlog_requests WHERE id=$1",
      [item.source_request_id],
    );
    const r = rows[0];
    return r
      ? { title: r.title, description: r.problem, status: r.status, confirmedDate: r.confirmed_delivery_date }
      : null;
  }
  if (item.source_project_id) {
    const { rows } = await db().query(
      "SELECT name,public_description,status,target_date_start FROM projects WHERE id=$1",
      [item.source_project_id],
    );
    const r = rows[0];
    return r
      ? { title: r.name, description: r.public_description || "", status: r.status, confirmedDate: r.target_date_start }
      : null;
  }
  return null;
}

function toItemRow(row: any): AlignmentItemRow {
  return {
    id: row.id,
    titleOverride: row.title_override,
    descriptionOverride: row.description_override,
    statusLabelOverride: row.status_label_override,
    amountValue: row.amount_value !== null ? Number(row.amount_value) : null,
    amountCurrency: row.amount_currency,
  };
}

// Live-resolved while the meeting is a draft (the mechanism for "approved
// updates flow in automatically") — called both for the prepare view and for
// building a fresh snapshot at mark-as-presented time.
export async function listResolvedItems(meetingId: string) {
  const { rows } = await db().query(
    "SELECT * FROM alignment_items WHERE meeting_id=$1 ORDER BY team_id, display_order",
    [meetingId],
  );
  const resolved = [];
  for (const row of rows) {
    const linked = await linkedRecordSnapshot(row);
    resolved.push({ teamId: row.team_id as string, ...resolveDisplayItem(toItemRow(row), linked) });
  }
  return resolved;
}

const AddItemInput = z
  .object({
    meetingId: z.string().uuid(),
    teamId: z.string().uuid(),
    sourceFeatureId: z.string().uuid().nullable().optional(),
    sourceRequestId: z.string().uuid().nullable().optional(),
    sourceProjectId: z.string().uuid().nullable().optional(),
    titleOverride: z.string().max(300).nullable().optional(),
    descriptionOverride: z.string().max(4000).nullable().optional(),
    statusLabelOverride: z.string().max(60).nullable().optional(),
    amountValue: z.number().nullable().optional(),
    amountCurrency: z.string().length(3).nullable().optional(),
  })
  .strict()
  .refine(
    (v) => [v.sourceFeatureId, v.sourceRequestId, v.sourceProjectId].filter(Boolean).length <= 1,
    "only one source link is allowed per item",
  );

// Direct PM add — an intentional user action, no second approval needed.
export async function addItem(user: string, body: unknown) {
  const input = AddItemInput.parse(body);
  const { rows } = await db().query("SELECT workspace_id FROM meetings WHERE id=$1 AND status='draft'", [
    input.meetingId,
  ]);
  if (!rows.length) throw Error("not_found");
  await requireMember(user, rows[0].workspace_id, "pm");
  const { rows: maxOrder } = await db().query(
    "SELECT COALESCE(MAX(display_order),-1)+1 AS next FROM alignment_items WHERE meeting_id=$1 AND team_id=$2",
    [input.meetingId, input.teamId],
  );
  const { rows: inserted } = await db().query(
    `INSERT INTO alignment_items(meeting_id,team_id,source_feature_id,source_request_id,source_project_id,
       title_override,description_override,status_label_override,amount_value,amount_currency,display_order,added_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [
      input.meetingId, input.teamId,
      input.sourceFeatureId ?? null, input.sourceRequestId ?? null, input.sourceProjectId ?? null,
      input.titleOverride ?? null, input.descriptionOverride ?? null, input.statusLabelOverride ?? null,
      input.amountValue ?? null, input.amountCurrency ?? null, maxOrder[0].next, user,
    ],
  );
  await audit(user, "alignment.item.added", { meetingId: input.meetingId, itemId: inserted[0].id });
  return { id: inserted[0].id };
}

const RemoveItemInput = z.object({ itemId: z.string().uuid() }).strict();
export async function removeItem(user: string, body: unknown) {
  const input = RemoveItemInput.parse(body);
  const { rows } = await db().query(
    `SELECT m.workspace_id FROM alignment_items ai JOIN meetings m ON m.id=ai.meeting_id
     WHERE ai.id=$1 AND m.status='draft'`,
    [input.itemId],
  );
  if (!rows.length) throw Error("not_found");
  await requireMember(user, rows[0].workspace_id, "pm");
  await db().query("DELETE FROM alignment_items WHERE id=$1", [input.itemId]);
  await audit(user, "alignment.item.removed", { itemId: input.itemId });
  return { removed: true };
}

const ReorderInput = z
  .object({ meetingId: z.string().uuid(), orderedItemIds: z.array(z.string().uuid()).min(1) })
  .strict();
export async function reorderItems(user: string, body: unknown) {
  const input = ReorderInput.parse(body);
  const { rows } = await db().query("SELECT workspace_id FROM meetings WHERE id=$1 AND status='draft'", [
    input.meetingId,
  ]);
  if (!rows.length) throw Error("not_found");
  await requireMember(user, rows[0].workspace_id, "pm");
  for (let i = 0; i < input.orderedItemIds.length; i++)
    await db().query(
      "UPDATE alignment_items SET display_order=$3 WHERE id=$1 AND meeting_id=$2",
      [input.orderedItemIds[i], input.meetingId, i],
    );
  return { saved: true };
}

const SuggestionInput = z
  .object({ meetingId: z.string().uuid(), teamId: z.string().uuid(), proposedItem: z.record(z.string(), z.unknown()) })
  .strict();
// Immediate (PRD A1) — Claude or a background job can write these freely;
// nothing is visible as a real highlight until a PM accepts one.
export async function createSuggestion(body: unknown) {
  const input = SuggestionInput.parse(body);
  const { rows } = await db().query(
    "INSERT INTO alignment_suggestions(meeting_id,team_id,proposed_item) VALUES($1,$2,$3) RETURNING id",
    [input.meetingId, input.teamId, JSON.stringify(input.proposedItem)],
  );
  return { id: rows[0].id };
}

export async function listSuggestions(meetingId: string) {
  const { rows } = await db().query(
    "SELECT id,team_id,proposed_item,status FROM alignment_suggestions WHERE meeting_id=$1 AND status='suggested' ORDER BY created_at",
    [meetingId],
  );
  return rows;
}

const SuggestionActionInput = z.object({ suggestionId: z.string().uuid() }).strict();
// Accepting a suggestion IS the approval (PRD A2) — turns the draft suggestion
// into a real alignment_items row.
export async function acceptSuggestion(user: string, body: unknown) {
  const input = SuggestionActionInput.parse(body);
  const { rows } = await db().query(
    `SELECT s.*, m.workspace_id, m.status AS meeting_status
     FROM alignment_suggestions s JOIN meetings m ON m.id = s.meeting_id
     WHERE s.id=$1 AND s.status='suggested'`,
    [input.suggestionId],
  );
  const s = rows[0];
  if (!s) throw Error("not_found");
  if (s.meeting_status !== "draft") throw Error("conflict");
  await requireMember(user, s.workspace_id, "pm");
  const p = s.proposed_item;
  const result = await addItem(user, {
    meetingId: s.meeting_id,
    teamId: s.team_id,
    sourceFeatureId: p.sourceFeatureId ?? null,
    sourceRequestId: p.sourceRequestId ?? null,
    sourceProjectId: p.sourceProjectId ?? null,
    titleOverride: p.titleOverride ?? null,
    descriptionOverride: p.descriptionOverride ?? null,
    statusLabelOverride: p.statusLabelOverride ?? null,
  });
  await db().query(
    "UPDATE alignment_items SET added_via='claude_approved', claude_suggestion_id=$2 WHERE id=$1",
    [result.id, input.suggestionId],
  );
  await db().query("UPDATE alignment_suggestions SET status='accepted' WHERE id=$1", [
    input.suggestionId,
  ]);
  await audit(user, "alignment.suggestion.accepted", { suggestionId: input.suggestionId });
  return { itemId: result.id };
}

export async function dismissSuggestion(user: string, body: unknown) {
  const input = SuggestionActionInput.parse(body);
  const { rowCount } = await db().query(
    "UPDATE alignment_suggestions SET status='dismissed' WHERE id=$1 AND status='suggested'",
    [input.suggestionId],
  );
  if (!rowCount) throw Error("not_found");
  await audit(user, "alignment.suggestion.dismissed", { suggestionId: input.suggestionId });
  return { dismissed: true };
}

// All of the workspace's active team columns are included, even ones with zero
// items in this particular meeting — the prepare/present views show every
// configured team, not just the ones that happen to have content right now.
async function buildSnapshotContent(workspaceId: string, meetingId: string) {
  const items = await listResolvedItems(meetingId);
  const teams = await listTeams(workspaceId);
  return { items, teams };
}

// Public presentation contains only approved public meeting information: when
// the meeting type is public, strip to the fields the public alignment view is
// allowed to show (title/status/confirmedDate/team) — never description or
// commercial amounts, which stay out of public_payload regardless.
function toPublicPayload(content: { items: any[]; teams: any[] }) {
  return {
    teams: content.teams,
    items: content.items.map((i) => ({
      teamId: i.teamId,
      title: i.title,
      statusLabel: i.statusLabel,
      confirmedDate: i.confirmedDate,
    })),
  };
}

const PresentInput = z.object({ meetingId: z.string().uuid() }).strict();
export async function markAsPresented(user: string, body: unknown) {
  const input = PresentInput.parse(body);
  const { rows } = await db().query(
    `SELECT m.workspace_id, m.status, mt.is_public FROM meetings m
     JOIN meeting_types mt ON mt.id = m.meeting_type_id WHERE m.id=$1`,
    [input.meetingId],
  );
  const meeting = rows[0];
  if (!meeting) throw Error("not_found");
  await requireMember(user, meeting.workspace_id, "pm");
  const content = await buildSnapshotContent(meeting.workspace_id, input.meetingId);
  const { rows: snap } = await db().query(
    `INSERT INTO alignment_snapshots(meeting_id,sequence,content,public_payload,presented_by)
     VALUES($1,1,$2,$3,$4) RETURNING id`,
    [
      input.meetingId,
      JSON.stringify(content),
      meeting.is_public ? JSON.stringify(toPublicPayload(content)) : null,
      user,
    ],
  );
  await db().query("UPDATE meetings SET status='presented' WHERE id=$1", [input.meetingId]);
  await audit(user, "alignment.presented", { meetingId: input.meetingId, snapshotId: snap[0].id });
  return { snapshotId: snap[0].id };
}

const AmendInput = z
  .object({ meetingId: z.string().uuid(), amendmentNote: z.string().min(1).max(1000) })
  .strict();
// Explicit PM amendment of a past presented meeting: the original snapshot row
// is never rewritten — this inserts a new, higher-sequence row and flips
// is_current, so history stays queryable and visible.
export async function amendPresentedMeeting(user: string, body: unknown) {
  const input = AmendInput.parse(body);
  const { rows } = await db().query(
    `SELECT m.workspace_id, mt.is_public, s.sequence FROM meetings m
     JOIN meeting_types mt ON mt.id = m.meeting_type_id
     JOIN alignment_snapshots s ON s.meeting_id = m.id AND s.is_current
     WHERE m.id=$1`,
    [input.meetingId],
  );
  const meeting = rows[0];
  if (!meeting) throw Error("not_found");
  await requireMember(user, meeting.workspace_id, "pm");
  const content = await buildSnapshotContent(meeting.workspace_id, input.meetingId);
  await db().query("UPDATE alignment_snapshots SET is_current=false WHERE meeting_id=$1 AND is_current", [
    input.meetingId,
  ]);
  const { rows: snap } = await db().query(
    `INSERT INTO alignment_snapshots(meeting_id,sequence,content,public_payload,amendment_note,presented_by)
     VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
    [
      input.meetingId,
      meeting.sequence + 1,
      JSON.stringify(content),
      meeting.is_public ? JSON.stringify(toPublicPayload(content)) : null,
      input.amendmentNote,
      user,
    ],
  );
  await audit(user, "alignment.amended", { meetingId: input.meetingId, snapshotId: snap[0].id });
  return { snapshotId: snap[0].id };
}

export async function getCurrentSnapshot(meetingId: string) {
  const { rows } = await db().query(
    "SELECT id,sequence,content,amendment_note,presented_at FROM alignment_snapshots WHERE meeting_id=$1 AND is_current",
    [meetingId],
  );
  return rows[0] || null;
}

export async function getMeetingHistory(meetingId: string) {
  const { rows } = await db().query(
    "SELECT id,sequence,amendment_note,presented_at,presented_by FROM alignment_snapshots WHERE meeting_id=$1 ORDER BY sequence ASC",
    [meetingId],
  );
  return rows;
}
