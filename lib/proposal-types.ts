import { z } from "zod";
import { CATEGORIES } from "./public-views.ts";

// Typed field subsets per shared entity table, mirroring db/migrations/002's CHECK
// constraints. A proposal's `change` is validated against exactly one of these
// (never a stringly-typed free-form blob), keyed by which table it targets.
// GitHub/ClickUp/alignment-specific payload shapes are added in their own phases.

export const REQUEST_STATUS = z.enum([
  "Pending alignment", "Pending estimation", "Pending timeline", "Planned",
  "In progress (design)", "In progress (tech)", "In testing", "Ready for release",
  "In release", "Delivered",
]);
export const FEATURE_STATUS = z.enum([
  "Pending estimation", "Pending timeline", "Planned", "In progress (design)",
  "In progress (tech)", "In testing", "Ready for release", "In release", "Delivered",
]);
export const PROJECT_STATUS = z.enum([
  "Unaddressed", "In discussion", "In progress", "Blocked", "On hold", "Live",
]);
const CATEGORY = z.enum(CATEGORIES);
const ISO_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const BacklogRequestFields = z
  .object({
    status: REQUEST_STATUS.optional(),
    assignedPmId: z.string().uuid().nullable().optional(),
    category: CATEGORY.optional(),
    additionalCategories: z.array(CATEGORY).optional(),
    confirmedDeliveryDate: ISO_DATE.nullable().optional(),
    estimateDesignDays: z.number().nonnegative().nullable().optional(),
    estimateEngineeringDays: z.number().nonnegative().nullable().optional(),
    estimateDesignNa: z.boolean().optional(),
    estimateEngineeringNa: z.boolean().optional(),
    estimateConfirmed: z.boolean().optional(),
  })
  .strict();

export const RoadmapFeatureFields = z
  .object({
    name: z.string().min(1).max(300).optional(),
    description: z.string().max(4000).optional(),
    ownerUserId: z.string().uuid().nullable().optional(),
    priority: z.string().max(60).nullable().optional(),
    targetDate: ISO_DATE.nullable().optional(),
    confirmedTargetDate: ISO_DATE.nullable().optional(),
    status: FEATURE_STATUS.optional(),
    estimateDesignDays: z.number().nonnegative().nullable().optional(),
    estimateEngineeringDays: z.number().nonnegative().nullable().optional(),
    estimateDesignNa: z.boolean().optional(),
    estimateEngineeringNa: z.boolean().optional(),
    estimateConfirmed: z.boolean().optional(),
    publishedSummary: z.string().max(4000).nullable().optional(),
    publishedTeamInfo: z.string().max(1000).nullable().optional(),
    blockers: z.string().max(2000).nullable().optional(),
    risks: z.string().max(2000).nullable().optional(),
  })
  .strict();

export const ProjectFields = z
  .object({
    name: z.string().min(1).max(300).optional(),
    accountOrPartner: z.string().max(300).nullable().optional(),
    publicDescription: z.string().max(4000).nullable().optional(),
    ownerUserId: z.string().uuid().nullable().optional(),
    participatingTeams: z.array(z.string().max(80)).optional(),
    status: PROJECT_STATUS.optional(),
    approvedSummary: z.string().max(4000).nullable().optional(),
    publicNextActions: z.array(z.string().max(300)).optional(),
    targetDateStart: ISO_DATE.nullable().optional(),
    targetDateEnd: ISO_DATE.nullable().optional(),
    privateCommercialNotes: z.string().max(4000).nullable().optional(),
  })
  .strict();

export const ProjectTaskFields = z
  .object({
    title: z.string().min(1).max(300).optional(),
    description: z.string().max(4000).optional(),
    ownerUserId: z.string().uuid().nullable().optional(),
    dueDate: ISO_DATE.nullable().optional(),
    status: z.enum(["To do", "In progress", "Done"]).optional(),
    links: z.array(z.string().url()).optional(),
  })
  .strict();

export const ProposedChange = z.discriminatedUnion("entityTable", [
  z.object({ entityTable: z.literal("backlog_requests"), fields: BacklogRequestFields }),
  z.object({ entityTable: z.literal("roadmap_features"), fields: RoadmapFeatureFields }),
  z.object({ entityTable: z.literal("projects"), fields: ProjectFields }),
  z.object({ entityTable: z.literal("project_tasks"), fields: ProjectTaskFields }),
]);
export type ProposedChange = z.infer<typeof ProposedChange>;

// Create-shaped field sets: unlike the *Fields schemas above (every field optional,
// diffed against an existing row), these require whatever the table's own NOT NULL
// columns require for a brand-new row and omit server-assigned columns (id, status
// defaults, version, workspace_id itself). Only the three entity tables the action
// matrix actually registers a `*.create*` action for get one — backlog_requests'
// only creation path is the public intake form (immediate, not approval-gated).
export const RoadmapFeatureCreateFields = z
  .object({
    name: z.string().min(1).max(300),
    description: z.string().max(4000).optional(),
    ownerUserId: z.string().uuid().nullable().optional(),
    priority: z.string().max(60).nullable().optional(),
    targetDate: ISO_DATE.nullable().optional(),
  })
  .strict();

export const ProjectCreateFields = z
  .object({
    name: z.string().min(1).max(300),
    kind: z.enum(["account_opportunity", "partnership"]),
    accountOrPartner: z.string().max(300).nullable().optional(),
    publicDescription: z.string().max(4000).nullable().optional(),
    ownerUserId: z.string().uuid().nullable().optional(),
    participatingTeams: z.array(z.string().max(80)).optional(),
    targetDateStart: ISO_DATE.nullable().optional(),
    targetDateEnd: ISO_DATE.nullable().optional(),
  })
  .strict();

// project_tasks has no workspace_id column of its own (scoped via project_id ->
// projects.workspace_id, see db/migrations/002) — projectId is required so the
// approval engine can verify the target project is in the proposing workspace
// before a proposal is even created.
export const ProjectTaskCreateFields = z
  .object({
    projectId: z.string().uuid(),
    title: z.string().min(1).max(300),
    description: z.string().max(4000).optional(),
    ownerUserId: z.string().uuid().nullable().optional(),
    dueDate: ISO_DATE.nullable().optional(),
  })
  .strict();

export const ProposedCreate = z.discriminatedUnion("entityTable", [
  z.object({ entityTable: z.literal("roadmap_features"), fields: RoadmapFeatureCreateFields }),
  z.object({ entityTable: z.literal("projects"), fields: ProjectCreateFields }),
  z.object({ entityTable: z.literal("project_tasks"), fields: ProjectTaskCreateFields }),
]);
export type ProposedCreate = z.infer<typeof ProposedCreate>;

// record.archive/record.delete/record.merge (action matrix L6/M1/M2): these act
// on an EXISTING record identified by the proposal's targetId, but (unlike a
// field-change) there is no "fields" diff to speak of — the payload is the
// action itself. project_tasks can be archived/deleted individually but is not
// independently mergeable (it moves with its project instead, see
// server/approval-engine.ts's merge execution).
const LIFECYCLE_ENTITY_TABLE = z.enum([
  "backlog_requests",
  "roadmap_features",
  "projects",
  "project_tasks",
]);
const MERGEABLE_ENTITY_TABLE = z.enum(["backlog_requests", "roadmap_features", "projects"]);

export const ProposedLifecycle = z.discriminatedUnion("action", [
  z.object({ action: z.literal("archive"), entityTable: LIFECYCLE_ENTITY_TABLE }).strict(),
  z.object({ action: z.literal("delete"), entityTable: LIFECYCLE_ENTITY_TABLE }).strict(),
  z
    .object({
      action: z.literal("merge"),
      entityTable: MERGEABLE_ENTITY_TABLE,
      sourceId: z.string().uuid(),
    })
    .strict(),
]);
export type ProposedLifecycle = z.infer<typeof ProposedLifecycle>;

export const ProposalEvidence = z
  .object({
    sourceRecordId: z.string().uuid().optional(),
    url: z.string().url().optional(),
    date: z.string().max(40).optional(),
  })
  .strict();

// Input to "create a proposal" (server/approval-engine.ts). actionType is checked
// against lib/action-registry.ts's ACTION_REGISTRY at the call site, not
// re-declared as a giant literal union here.
export const ProposalCreateInput = z
  .object({
    workspaceId: z.string().uuid(),
    actionType: z.string().min(1),
    targetId: z.string().uuid().nullable(),
    targetVersion: z.number().int().nullable(),
    change: z.union([ProposedChange, ProposedCreate, ProposedLifecycle]),
    evidence: z.array(ProposalEvidence).default([]),
    idempotencyKey: z.string().min(1).max(200),
    batchId: z.string().uuid().nullable().optional(),
    dependsOn: z.array(z.string().uuid()).default([]),
  })
  .strict();
export type ProposalCreateInput = z.infer<typeof ProposalCreateInput>;

// The TS/zod field names above are deliberately plain camelCase mirroring the DB's
// snake_case columns one-for-one (verified by hand for every field in this file) —
// a single mechanical converter is safe here because both sides were authored
// together, not derived independently.
export function camelToSnake(key: string) {
  return key.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase());
}
