import "server-only";
import { z } from "zod";
import { db } from "./db.ts";
import { env } from "./config.ts";
import {
  toPublicBacklogItem,
  toPublicRoadmapItem,
  toPublicProjectItem,
  CATEGORIES,
} from "../lib/public-views.ts";

// Exactly one workspace is exposed publicly per deployment (Prepit's real use case
// is one shared workspace, not a multi-tenant SaaS) — set once an admin's workspace
// id is known (GET /api/os/workspace returns it). Never derived from a request path,
// which would let a caller probe other workspaces' public data.
export function publicWorkspaceId() {
  return env("PUBLIC_WORKSPACE_ID");
}

const PAGE = { page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) };

function paginate(page: number, pageSize: number) {
  return { limit: pageSize, offset: (page - 1) * pageSize };
}

// Query-string params are intentionally lenient (not .strict()): a stray extra
// param from a browser/extension/future link should never 500 a public page —
// unlike POST bodies, where exactness is enforced (see ProposalCreateInput, Intake).
const BacklogQuery = z.object({
  ...PAGE,
  q: z.string().max(200).optional(),
  status: z.string().max(60).optional(),
  team: z.string().max(80).optional(),
  category: z.enum(CATEGORIES).optional(),
  sort: z.enum(["newest", "oldest", "title", "status"]).default("newest"),
});

export async function publicBacklog(params: Record<string, unknown>) {
  const input = BacklogQuery.parse(params);
  const workspaceId = publicWorkspaceId();
  // Archived/deleted/merged-away records are hidden by default everywhere, not
  // just here — same exclusion in the facets query below and in publicRoadmap/
  // publicProjects (none of these had any prior status-based exclusion at all).
  const where = ["workspace_id = $1", "archived_at IS NULL", "deleted_at IS NULL", "merged_into_id IS NULL"];
  const values: unknown[] = [workspaceId];
  if (input.q) {
    values.push(`%${input.q}%`);
    where.push(
      `(title ILIKE $${values.length} OR requester_name ILIKE $${values.length} OR requesting_team ILIKE $${values.length})`,
    );
  }
  if (input.status) {
    values.push(input.status);
    where.push(`status = $${values.length}`);
  }
  if (input.team) {
    values.push(input.team);
    where.push(`requesting_team = $${values.length}`);
  }
  if (input.category) {
    values.push(input.category);
    where.push(`category = $${values.length}`);
  }
  const whereSql = where.join(" AND ");
  const orderBy =
    input.sort === "oldest"
      ? "created_at ASC"
      : input.sort === "title"
        ? "title ASC"
        : input.sort === "status"
          ? "status ASC"
          : "created_at DESC";
  const { limit, offset } = paginate(input.page, input.pageSize);
  const { rows } = await db().query(
    `SELECT id,reference,title,requester_name,requesting_team,category,status,confirmed_delivery_date
     FROM backlog_requests WHERE ${whereSql} ORDER BY ${orderBy}
     LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, limit, offset],
  );
  const { rows: countRows } = await db().query(
    `SELECT count(*)::int AS n FROM backlog_requests WHERE ${whereSql}`,
    values,
  );
  const { rows: facetRows } = await db().query(
    "SELECT DISTINCT status, requesting_team, category FROM backlog_requests WHERE workspace_id=$1 AND archived_at IS NULL AND deleted_at IS NULL AND merged_into_id IS NULL",
    [workspaceId],
  );
  return {
    items: rows.map(toPublicBacklogItem),
    page: input.page,
    pageSize: input.pageSize,
    total: countRows[0].n,
    facets: {
      statuses: [...new Set(facetRows.map((r: any) => r.status))],
      teams: [...new Set(facetRows.map((r: any) => r.requesting_team))],
      categories: [...new Set(facetRows.map((r: any) => r.category))],
    },
  };
}

const RoadmapQuery = z
  .object({
    ...PAGE,
    q: z.string().max(200).optional(),
    status: z.string().max(60).optional(),
    sort: z.enum(["target", "status", "title"]).default("target"),
  });

export async function publicRoadmap(params: Record<string, unknown>) {
  const input = RoadmapQuery.parse(params);
  const workspaceId = publicWorkspaceId();
  const where = ["workspace_id = $1", "archived_at IS NULL", "deleted_at IS NULL", "merged_into_id IS NULL"];
  const values: unknown[] = [workspaceId];
  if (input.q) {
    values.push(`%${input.q}%`);
    where.push(`name ILIKE $${values.length}`);
  }
  if (input.status) {
    values.push(input.status);
    where.push(`status = $${values.length}`);
  }
  const whereSql = where.join(" AND ");
  const orderBy =
    input.sort === "status"
      ? "status ASC"
      : input.sort === "title"
        ? "name ASC"
        : "confirmed_target_date ASC NULLS LAST";
  const { limit, offset } = paginate(input.page, input.pageSize);
  const { rows } = await db().query(
    `SELECT id,name,status,confirmed_target_date,published_summary,published_team_info
     FROM roadmap_features WHERE ${whereSql} ORDER BY ${orderBy}
     LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, limit, offset],
  );
  const { rows: countRows } = await db().query(
    `SELECT count(*)::int AS n FROM roadmap_features WHERE ${whereSql}`,
    values,
  );
  return {
    items: rows.map(toPublicRoadmapItem),
    page: input.page,
    pageSize: input.pageSize,
    total: countRows[0].n,
  };
}

const ProjectsQuery = z
  .object({
    ...PAGE,
    q: z.string().max(200).optional(),
    status: z.string().max(60).optional(),
    team: z.string().max(80).optional(),
    sort: z.enum(["newest", "title", "status"]).default("newest"),
  });

export async function publicProjects(params: Record<string, unknown>) {
  const input = ProjectsQuery.parse(params);
  const workspaceId = publicWorkspaceId();
  const where = [
    "p.workspace_id = $1",
    "p.archived_at IS NULL",
    "p.deleted_at IS NULL",
    "p.merged_into_id IS NULL",
  ];
  const values: unknown[] = [workspaceId];
  if (input.q) {
    values.push(`%${input.q}%`);
    where.push(`(p.name ILIKE $${values.length} OR p.account_or_partner ILIKE $${values.length})`);
  }
  if (input.status) {
    values.push(input.status);
    where.push(`p.status = $${values.length}`);
  }
  if (input.team) {
    values.push(input.team);
    where.push(`$${values.length} = ANY(p.participating_teams)`);
  }
  const whereSql = where.join(" AND ");
  const orderBy =
    input.sort === "title"
      ? "p.name ASC"
      : input.sort === "status"
        ? "p.status ASC"
        : "p.created_at DESC";
  const { limit, offset } = paginate(input.page, input.pageSize);
  const { rows } = await db().query(
    `SELECT p.id,p.name,p.account_or_partner,p.public_description,p.status,p.participating_teams,
            u.display_name AS owner_display_name, p.approved_summary,p.public_next_actions,
            p.target_date_start,p.target_date_end
     FROM projects p LEFT JOIN app_users u ON u.id = p.owner_user_id
     WHERE ${whereSql} ORDER BY ${orderBy}
     LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, limit, offset],
  );
  const { rows: countRows } = await db().query(
    `SELECT count(*)::int AS n FROM projects p WHERE ${whereSql}`,
    values,
  );
  return {
    items: rows.map(toPublicProjectItem),
    page: input.page,
    pageSize: input.pageSize,
    total: countRows[0].n,
  };
}

// Served ONLY from alignment_snapshots.public_payload — never recomputed from
// live tables — so a later change to an underlying feature/project can never
// retroactively alter what was publicly shown for a past meeting. Pending
// (unpresented) content and non-public meeting types are structurally excluded
// by this query, not filtered after the fact.
export async function publicAlignments(params: Record<string, unknown>) {
  const input = z.object({ ...PAGE }).parse(params);
  const workspaceId = publicWorkspaceId();
  const { limit, offset } = paginate(input.page, input.pageSize);
  const { rows } = await db().query(
    `SELECT s.id, s.meeting_id, s.presented_at, mt.name AS meeting_type_name, m.title
     FROM alignment_snapshots s
     JOIN meetings m ON m.id = s.meeting_id
     JOIN meeting_types mt ON mt.id = m.meeting_type_id
     WHERE mt.workspace_id = $1 AND mt.is_public = true AND s.is_current = true
       AND s.public_payload IS NOT NULL
     ORDER BY s.presented_at DESC
     LIMIT $2 OFFSET $3`,
    [workspaceId, limit, offset],
  );
  return {
    items: rows.map((r) => ({
      meetingId: r.meeting_id,
      title: r.title,
      meetingTypeName: r.meeting_type_name,
      presentedAt: r.presented_at,
    })),
    page: input.page,
    pageSize: input.pageSize,
  };
}

export async function publicAlignmentDetail(meetingId: string) {
  // A malformed id is treated the same as "not found" — never a raw DB type-cast
  // error, and never a validation detail leaked to an anonymous caller.
  if (!z.string().uuid().safeParse(meetingId).success) throw Error("not_found");
  const workspaceId = publicWorkspaceId();
  const { rows } = await db().query(
    `SELECT s.public_payload, s.presented_at, mt.name AS meeting_type_name, m.title
     FROM alignment_snapshots s
     JOIN meetings m ON m.id = s.meeting_id
     JOIN meeting_types mt ON mt.id = m.meeting_type_id
     WHERE m.id = $1 AND mt.workspace_id = $2 AND mt.is_public = true
       AND s.is_current = true AND s.public_payload IS NOT NULL`,
    [meetingId, workspaceId],
  );
  if (!rows.length) throw Error("not_found");
  const r = rows[0];
  return {
    title: r.title,
    meetingTypeName: r.meeting_type_name,
    presentedAt: r.presented_at,
    ...r.public_payload,
  };
}

// GET-only dispatcher, structurally separate from server/api.ts's authenticated
// dispatcher, so a mutating route can never land on this public, unauthenticated
// surface by accident.
export async function handlePublic(path: string[], searchParams: URLSearchParams) {
  const params = Object.fromEntries(searchParams.entries());
  const key = path.join("/");
  if (key === "backlog") return publicBacklog(params);
  if (key === "roadmap") return publicRoadmap(params);
  if (key === "projects") return publicProjects(params);
  if (key === "alignments") return publicAlignments(params);
  if (path[0] === "alignments" && path[1])
    return publicAlignmentDetail(z.string().uuid().parse(path[1]));
  throw Error("not_found");
}
