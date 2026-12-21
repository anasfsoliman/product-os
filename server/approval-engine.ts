import "server-only";
import { z } from "zod";
import { db, audit } from "./db.ts";
import { requireMember } from "./workspace-auth.ts";
import { ACTION_REGISTRY } from "../lib/action-registry.ts";
import { ProposalCreateInput, ProposedCreate, camelToSnake } from "../lib/proposal-types.ts";
import { updateVersioned, insertEntity, type EntityTable } from "./concurrency.ts";

function registryEntry(actionType: string) {
  const entry = (
    ACTION_REGISTRY as Record<
      string,
      { mode: string; entityTable?: EntityTable }
    >
  )[actionType];
  if (!entry) throw Error("unknown_action_type");
  return entry;
}

// Approval-gated FIELD CHANGES on an existing shared record, or (when targetId
// is null) a brand-new record for the three entities the action matrix registers
// a `*.create*` action for (feature.create, project.create,
// project.task.create_assign_change — see createRecordProposal below).
// Non-entity actions (GitHub/ClickUp writes, alignment publishing, merges) get
// their own execution paths in later phases, once those connectors exist to act
// against.
export async function createProposal(userId: string, body: unknown) {
  const input = ProposalCreateInput.parse(body);
  const entry = registryEntry(input.actionType);
  if (entry.mode !== "approval") throw Error("action_not_approval_gated");
  if (!entry.entityTable) throw Error("action_not_a_field_change");
  if (input.change.entityTable !== entry.entityTable)
    throw Error("entity_table_mismatch");
  await requireMember(userId, input.workspaceId, "contributor");
  if (!input.targetId)
    return createRecordProposal(userId, input, entry.entityTable);

  const fieldKeys = Object.keys(input.change.fields);
  if (!fieldKeys.length) throw Error("invalid_request");
  const cols = fieldKeys.map(camelToSnake);
  const { rows: target } = await db().query(
    `SELECT version, ${cols.join(",")} FROM ${entry.entityTable} WHERE id=$1 AND workspace_id=$2`,
    [input.targetId, input.workspaceId],
  );
  if (!target.length) throw Error("not_found");
  const currentValue = Object.fromEntries(
    fieldKeys.map((k, i) => [k, target[0][cols[i]]]),
  );

  const { rows } = await db().query(
    `INSERT INTO proposals(workspace_id, action_type, target_table, target_id, target_version, current_value, proposed_value, public_fields_affected, evidence, idempotency_key, depends_on, batch_id, created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (workspace_id, idempotency_key) DO NOTHING
     RETURNING id, status`,
    [
      input.workspaceId,
      input.actionType,
      entry.entityTable,
      input.targetId,
      target[0].version,
      JSON.stringify(currentValue),
      JSON.stringify(input.change.fields),
      // Narrowing to the true public-view allowlist intersection is a later phase;
      // for now this over-approximates as "every changed field", which is safe
      // (never under-reports a public-field effect).
      fieldKeys.map(camelToSnake),
      JSON.stringify(input.evidence),
      input.idempotencyKey,
      input.dependsOn,
      input.batchId ?? null,
      userId,
    ],
  );
  if (!rows.length) throw Error("duplicate_proposal");
  await audit(userId, "proposal.created", {
    workspaceId: input.workspaceId,
    proposalId: rows[0].id,
    actionType: input.actionType,
  });
  return { id: rows[0].id, status: rows[0].status };
}

// Record-creation proposals have no existing row to diff against: current_value
// stays '{}', target_id/target_version stay null until approveProposal inserts
// the new row and fills target_id in. project_tasks has no workspace_id column
// of its own (see db/migrations/002) — scoping is enforced here by checking the
// named project's workspace_id directly, before a proposal referencing it is
// ever created.
async function createRecordProposal(
  userId: string,
  input: ProposalCreateInput,
  entityTable: EntityTable,
) {
  const parsed = ProposedCreate.safeParse(input.change);
  if (!parsed.success) throw Error("invalid_request");
  if (entityTable === "project_tasks") {
    const fields = parsed.data.fields as { projectId: string };
    const { rows } = await db().query("SELECT workspace_id FROM projects WHERE id=$1", [
      fields.projectId,
    ]);
    if (!rows.length || rows[0].workspace_id !== input.workspaceId)
      throw Error("not_found");
  }

  const { rows } = await db().query(
    `INSERT INTO proposals(workspace_id, action_type, target_table, target_id, target_version, current_value, proposed_value, public_fields_affected, evidence, idempotency_key, depends_on, batch_id, created_by)
     VALUES($1,$2,$3,NULL,NULL,'{}',$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (workspace_id, idempotency_key) DO NOTHING
     RETURNING id, status`,
    [
      input.workspaceId,
      input.actionType,
      entityTable,
      JSON.stringify(parsed.data.fields),
      Object.keys(parsed.data.fields).map(camelToSnake),
      JSON.stringify(input.evidence),
      input.idempotencyKey,
      input.dependsOn,
      input.batchId ?? null,
      userId,
    ],
  );
  if (!rows.length) throw Error("duplicate_proposal");
  await audit(userId, "proposal.created", {
    workspaceId: input.workspaceId,
    proposalId: rows[0].id,
    actionType: input.actionType,
  });
  return { id: rows[0].id, status: rows[0].status };
}

const ApproveInput = z
  .object({
    proposalId: z.string().uuid(),
    workspaceId: z.string().uuid(),
    editedFields: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

// Approve (optionally with PM edits applied in the same step, per the PRD's
// "edit then approve" combined action) and execute: claim -> re-validate the
// target's current version -> apply -> record result. Never a silent overwrite;
// a version mismatch surfaces as stale_target for refreshed review.
export async function approveProposal(userId: string, body: unknown) {
  const input = ApproveInput.parse(body);
  await requireMember(userId, input.workspaceId, "pm");
  const claimed = await db().query(
    "UPDATE proposals SET status='executing' WHERE id=$1 AND workspace_id=$2 AND status='pending' AND expires_at>now() RETURNING *",
    [input.proposalId, input.workspaceId],
  );
  if (!claimed.rows.length) throw Error("proposal_expired");
  const proposal = claimed.rows[0];

  if (proposal.depends_on?.length) {
    const deps = await db().query("SELECT status FROM proposals WHERE id = ANY($1)", [
      proposal.depends_on,
    ]);
    if (deps.rows.some((d: any) => d.status !== "succeeded")) {
      await db().query("UPDATE proposals SET status='pending' WHERE id=$1", [
        input.proposalId,
      ]);
      throw Error("dependency_not_ready");
    }
  }

  const fields: Record<string, unknown> =
    input.editedFields ?? proposal.proposed_value;
  try {
    let version: number;
    let createdId: string | undefined;
    if (proposal.target_id === null) {
      const snakeFields = Object.fromEntries(
        Object.keys(fields).map((k) => [camelToSnake(k), fields[k]]),
      );
      const targetTable = proposal.target_table as EntityTable;
      if (targetTable === "project_tasks") {
        // Re-verify workspace scope here too, in case an edit-then-approve
        // changed projectId to a project outside this workspace.
        const { rows } = await db().query("SELECT workspace_id FROM projects WHERE id=$1", [
          snakeFields.project_id,
        ]);
        if (!rows.length || rows[0].workspace_id !== input.workspaceId)
          throw Error("not_found");
      } else {
        snakeFields.workspace_id = input.workspaceId;
      }
      const created = await insertEntity(
        (sql, values) => db().query(sql, values),
        targetTable,
        snakeFields,
      );
      version = created.version;
      createdId = created.id;
    } else {
      version = await updateVersioned(
        (sql, values) => db().query(sql, values),
        proposal.target_table as EntityTable,
        proposal.target_id,
        proposal.target_version,
        Object.fromEntries(
          Object.keys(fields).map((k) => [camelToSnake(k), fields[k]]),
        ),
      );
    }
    await db().query(
      "UPDATE proposals SET status='succeeded', approved_by=$2, approved_at=now(), proposed_value=$3, result=$4, target_id=COALESCE(target_id,$5) WHERE id=$1",
      [
        input.proposalId,
        userId,
        JSON.stringify(fields),
        JSON.stringify({ newVersion: version, edited: !!input.editedFields, createdId }),
        createdId ?? null,
      ],
    );
    await audit(userId, "proposal.approved", {
      workspaceId: input.workspaceId,
      proposalId: input.proposalId,
      edited: !!input.editedFields,
    });
    return { status: "succeeded", version, createdId };
  } catch (e) {
    const message = e instanceof Error ? e.message : "operation_failed";
    const status = message === "stale_target" ? "stale_target" : "conflict";
    await db().query("UPDATE proposals SET status=$2, result=$3 WHERE id=$1", [
      input.proposalId,
      status,
      JSON.stringify({ error: message }),
    ]);
    throw e;
  }
}

const DismissInput = z
  .object({ proposalId: z.string().uuid(), workspaceId: z.string().uuid() })
  .strict();
export async function dismissProposal(userId: string, body: unknown) {
  const input = DismissInput.parse(body);
  await requireMember(userId, input.workspaceId, "pm");
  const { rowCount } = await db().query(
    "UPDATE proposals SET status='dismissed' WHERE id=$1 AND workspace_id=$2 AND status='pending'",
    [input.proposalId, input.workspaceId],
  );
  if (!rowCount) throw Error("not_found");
  await audit(userId, "proposal.dismissed", {
    workspaceId: input.workspaceId,
    proposalId: input.proposalId,
  });
  return { dismissed: true };
}

const BatchInput = z
  .object({
    workspaceId: z.string().uuid(),
    proposalIds: z.array(z.string().uuid()).min(1).max(50),
  })
  .strict();

// Dependency-ordered: a proposal whose depends_on isn't satisfied yet is retried
// on a later pass rather than failed outright, so batch order doesn't matter.
export async function batchApprove(userId: string, body: unknown) {
  const input = BatchInput.parse(body);
  const results: Record<string, { status: string; error?: string }> = {};
  const pending = new Set(input.proposalIds);
  let progressed = true;
  while (progressed && pending.size) {
    progressed = false;
    for (const id of [...pending]) {
      try {
        const r = await approveProposal(userId, {
          proposalId: id,
          workspaceId: input.workspaceId,
        });
        results[id] = { status: r.status };
        pending.delete(id);
        progressed = true;
      } catch (e) {
        const message = e instanceof Error ? e.message : "operation_failed";
        if (message === "dependency_not_ready") continue;
        results[id] = { status: "failed", error: message };
        pending.delete(id);
        progressed = true;
      }
    }
  }
  for (const id of pending)
    results[id] = { status: "failed", error: "dependency_not_ready" };
  return { results };
}

// Backs the project picker in the "new task" creation form — project_tasks has
// no workspace_id column of its own, so a client proposing one needs a list of
// this workspace's project ids/names to choose from.
export async function listWorkspaceProjects(userId: string, workspaceId: string) {
  z.string().uuid().parse(workspaceId);
  await requireMember(userId, workspaceId, "contributor");
  const { rows } = await db().query(
    "SELECT id, name FROM projects WHERE workspace_id=$1 ORDER BY name",
    [workspaceId],
  );
  return rows;
}

export async function listProposals(
  userId: string,
  workspaceId: string,
  status?: string,
) {
  z.string().uuid().parse(workspaceId);
  await requireMember(userId, workspaceId, "pm");
  const { rows } = await db().query(
    "SELECT id,action_type,target_table,target_id,target_version,current_value,proposed_value,public_fields_affected,evidence,status,created_by,approved_by,approved_at,created_at,expires_at FROM proposals WHERE workspace_id=$1" +
      (status ? " AND status=$2" : "") +
      " ORDER BY created_at DESC LIMIT 200",
    status ? [workspaceId, status] : [workspaceId],
  );
  return rows;
}
