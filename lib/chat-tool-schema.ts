import { z } from "zod";
import { ProposedChange, ProposedCreate } from "./proposal-types.ts";
import { ACTION_REGISTRY, type ActionType } from "./action-registry.ts";

// Deliberately looser than the real ProposedChange discriminated union — asking
// a model to perfectly match a strict per-table schema up front is unreliable.
// The real validation is validateChatProposal() below, against the exact same
// schemas/registry the approval engine itself enforces for every other caller.
export const ChatProposalToolInput = z
  .object({
    actionType: z.string(),
    entityTable: z.enum(["backlog_requests", "roadmap_features", "projects", "project_tasks"]),
    targetId: z.string().uuid(),
    fields: z.record(z.string(), z.unknown()),
    rationale: z.string().min(1).max(500),
    evidenceSourceRecordIds: z.array(z.string().uuid()).default([]),
  })
  .strict();
export type ChatProposalToolInput = z.infer<typeof ChatProposalToolInput>;

export type ValidatedChatProposal =
  | {
      ok: true;
      actionType: ActionType;
      entityTable: "backlog_requests" | "roadmap_features" | "projects" | "project_tasks";
      targetId: string;
      fields: Record<string, unknown>;
      rationale: string;
      evidenceSourceRecordIds: string[];
    }
  | { ok: false; reason: string };

// Re-validates a model's tool call against the real action registry and
// per-entity field schemas — never trusts the model's own claim about which
// action type is valid or what shape its proposed fields are in. A chat
// question never authorises a write by itself; this is what stands between
// "the model said so" and a real (still approval-gated) proposal existing.
export function validateChatProposal(raw: unknown): ValidatedChatProposal {
  const parsed = ChatProposalToolInput.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "malformed_tool_call" };
  const entry = (
    ACTION_REGISTRY as Record<string, { mode: string; entityTable?: string }>
  )[parsed.data.actionType];
  if (!entry) return { ok: false, reason: "unknown_action_type" };
  if (entry.mode !== "approval") return { ok: false, reason: "action_not_approval_gated" };
  if (entry.entityTable !== parsed.data.entityTable)
    return { ok: false, reason: "entity_table_mismatch" };
  const changeResult = ProposedChange.safeParse({
    entityTable: parsed.data.entityTable,
    fields: parsed.data.fields,
  });
  if (!changeResult.success) return { ok: false, reason: "invalid_fields" };
  return {
    ok: true,
    actionType: parsed.data.actionType as ActionType,
    entityTable: parsed.data.entityTable,
    targetId: parsed.data.targetId,
    fields: (changeResult.data as { fields: Record<string, unknown> }).fields,
    rationale: parsed.data.rationale,
    evidenceSourceRecordIds: parsed.data.evidenceSourceRecordIds,
  };
}

// Chat-initiated record creation (no existing targetId). Same deliberately-loose
// tool input as ChatProposalToolInput above, re-validated against ProposedCreate's
// create-shaped per-table schemas (required NOT NULL fields only) — never the
// all-optional field-change schemas, and never trusting the model's own claim
// about which fields a brand-new row needs.
export const ChatCreateToolInput = z
  .object({
    actionType: z.string(),
    entityTable: z.enum(["roadmap_features", "projects", "project_tasks"]),
    fields: z.record(z.string(), z.unknown()),
    rationale: z.string().min(1).max(500),
    evidenceSourceRecordIds: z.array(z.string().uuid()).default([]),
  })
  .strict();
export type ChatCreateToolInput = z.infer<typeof ChatCreateToolInput>;

export type ValidatedChatCreate =
  | {
      ok: true;
      actionType: ActionType;
      entityTable: "roadmap_features" | "projects" | "project_tasks";
      fields: Record<string, unknown>;
      rationale: string;
      evidenceSourceRecordIds: string[];
    }
  | { ok: false; reason: string };

export function validateChatCreateProposal(raw: unknown): ValidatedChatCreate {
  const parsed = ChatCreateToolInput.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "malformed_tool_call" };
  const entry = (
    ACTION_REGISTRY as Record<string, { mode: string; entityTable?: string }>
  )[parsed.data.actionType];
  if (!entry) return { ok: false, reason: "unknown_action_type" };
  if (entry.mode !== "approval") return { ok: false, reason: "action_not_approval_gated" };
  if (entry.entityTable !== parsed.data.entityTable)
    return { ok: false, reason: "entity_table_mismatch" };
  const createResult = ProposedCreate.safeParse({
    entityTable: parsed.data.entityTable,
    fields: parsed.data.fields,
  });
  if (!createResult.success) return { ok: false, reason: "invalid_fields" };
  return {
    ok: true,
    actionType: parsed.data.actionType as ActionType,
    entityTable: parsed.data.entityTable,
    fields: (createResult.data as { fields: Record<string, unknown> }).fields,
    rationale: parsed.data.rationale,
    evidenceSourceRecordIds: parsed.data.evidenceSourceRecordIds,
  };
}
