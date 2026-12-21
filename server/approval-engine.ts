import "server-only";
import { z } from "zod";
import { db, audit } from "./db.ts";
import { requireMember } from "./workspace-auth.ts";
import { ACTION_REGISTRY } from "../lib/action-registry.ts";
import {
  ProposalCreateInput,
  ProposedChange,
  ProposedCreate,
  ProposedLifecycle,
  camelToSnake,
} from "../lib/proposal-types.ts";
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

// record.archive/record.delete/record.merge (action matrix L6/M1/M2) have no
// static entityTable in ACTION_REGISTRY — unlike every field-change/create
// action, one shared action key applies across whichever entity table the
// proposal names, so they're routed by actionType rather than entry.entityTable.
const LIFECYCLE_EXPECTED_ACTION: Record<string, "archive" | "delete" | "merge"> = {
  "record.archive": "archive",
  "record.delete": "delete",
  "record.merge": "merge",
};

function mergeLinkedType(table: EntityTable) {
  return table === "backlog_requests" ? "request" : table === "roadmap_features" ? "feature" : "project";
}

// A row eligible to be acted on: still in-scope for this workspace, and not
// already archived/deleted/merged away (so a stale/duplicate action against an
// already-resolved record surfaces as not_found instead of silently re-applying).
async function fetchActiveRow(entityTable: EntityTable, id: string, workspaceId: string) {
  if (entityTable === "project_tasks") {
    const { rows } = await db().query(
      `SELECT t.version FROM project_tasks t JOIN projects p ON p.id=t.project_id
       WHERE t.id=$1 AND p.workspace_id=$2 AND t.archived_at IS NULL AND t.deleted_at IS NULL`,
      [id, workspaceId],
    );
    return rows[0] as { version: number } | undefined;
  }
  const { rows } = await db().query(
    `SELECT version FROM ${entityTable} WHERE id=$1 AND workspace_id=$2
     AND archived_at IS NULL AND deleted_at IS NULL AND merged_into_id IS NULL`,
    [id, workspaceId],
  );
  return rows[0] as { version: number } | undefined;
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
  await requireMember(userId, input.workspaceId, "contributor");

  if (input.actionType in LIFECYCLE_EXPECTED_ACTION)
    return createLifecycleProposal(userId, input);

  if (!entry.entityTable) throw Error("action_not_a_field_change");
  if (input.change.entityTable !== entry.entityTable)
    throw Error("entity_table_mismatch");
  if (!input.targetId)
    return createRecordProposal(userId, input, entry.entityTable);

  // input.change is typed as a union (field-change | create | lifecycle) at the
  // zod level; narrow it back to the field-change shape now that the lifecycle
  // and create branches above have both already returned.
  const changeParsed = ProposedChange.safeParse(input.change);
  if (!changeParsed.success) throw Error("invalid_request");
  const fieldKeys = Object.keys(changeParsed.data.fields);
  if (!fieldKeys.length) throw Error("invalid_request");
  const cols = fieldKeys.map(camelToSnake);
  // project_tasks has no workspace_id column of its own (see db/migrations/002)
  // — this previously queried a nonexistent column for every project_tasks
  // field-change proposal (e.g. project.task.complete), which would have 500'd
  // at the SQL level the first time anyone actually exercised that action.
  // Also excludes an already archived/deleted/merged-away target, the same way
  // fetchActiveRow does for lifecycle actions, everywhere a target is resolved.
  const { rows: target } = await db().query(
    entry.entityTable === "project_tasks"
      ? `SELECT t.version, ${cols.map((c) => `t.${c}`).join(",")} FROM project_tasks t
         JOIN projects p ON p.id=t.project_id
         WHERE t.id=$1 AND p.workspace_id=$2 AND t.archived_at IS NULL AND t.deleted_at IS NULL`
      : `SELECT version, ${cols.join(",")} FROM ${entry.entityTable} WHERE id=$1 AND workspace_id=$2
         AND archived_at IS NULL AND deleted_at IS NULL AND merged_into_id IS NULL`,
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
      JSON.stringify(changeParsed.data.fields),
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

// record.archive/record.delete/record.merge: acts on an EXISTING row (always a
// non-null targetId), but there's no field diff — current_value stays '{}' and
// proposed_value is the action payload itself (entityTable/action/sourceId),
// not a set of changed columns. public_fields_affected gets a sentinel rather
// than real column names, purely so the inbox's existing "affects public
// fields" badge still fires (removing/merging a record always affects every
// public field it had).
async function createLifecycleProposal(userId: string, input: ProposalCreateInput) {
  const parsed = ProposedLifecycle.safeParse(input.change);
  if (!parsed.success) throw Error("invalid_request");
  if (LIFECYCLE_EXPECTED_ACTION[input.actionType] !== parsed.data.action)
    throw Error("action_mismatch");
  if (!input.targetId) throw Error("invalid_request");
  const entityTable = parsed.data.entityTable as EntityTable;

  const target = await fetchActiveRow(entityTable, input.targetId, input.workspaceId);
  if (!target) throw Error("not_found");
  if (parsed.data.action === "merge") {
    if (parsed.data.sourceId === input.targetId) throw Error("invalid_request");
    const source = await fetchActiveRow(entityTable, parsed.data.sourceId, input.workspaceId);
    if (!source) throw Error("not_found");
  }

  const { rows } = await db().query(
    `INSERT INTO proposals(workspace_id, action_type, target_table, target_id, target_version, current_value, proposed_value, public_fields_affected, evidence, idempotency_key, depends_on, batch_id, created_by)
     VALUES($1,$2,$3,$4,$5,'{}',$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (workspace_id, idempotency_key) DO NOTHING
     RETURNING id, status`,
    [
      input.workspaceId,
      input.actionType,
      entityTable,
      input.targetId,
      target.version,
      JSON.stringify(parsed.data),
      ["record_visibility"],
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

// Repoints every link table so the surviving record keeps the union of both
// records' connections, then archives+flags the merged-away row (never a real
// DELETE — see db/migrations/009_record_lifecycle.sql). Re-verifies both rows
// are still active/in-scope at approval time, in case either changed between
// proposing and approving.
async function executeMerge(table: EntityTable, targetId: string, sourceId: string, workspaceId: string) {
  const target = await fetchActiveRow(table, targetId, workspaceId);
  if (!target) throw Error("not_found");
  const source = await fetchActiveRow(table, sourceId, workspaceId);
  if (!source) throw Error("not_found");

  if (table === "backlog_requests") {
    await db().query(
      "INSERT INTO request_feature_links(request_id, feature_id) SELECT $1, feature_id FROM request_feature_links WHERE request_id=$2 ON CONFLICT DO NOTHING",
      [targetId, sourceId],
    );
    await db().query("DELETE FROM request_feature_links WHERE request_id=$1", [sourceId]);
    await db().query(
      "INSERT INTO project_request_links(project_id, request_id) SELECT project_id, $1 FROM project_request_links WHERE request_id=$2 ON CONFLICT DO NOTHING",
      [targetId, sourceId],
    );
    await db().query("DELETE FROM project_request_links WHERE request_id=$1", [sourceId]);
  } else if (table === "roadmap_features") {
    await db().query(
      "INSERT INTO request_feature_links(request_id, feature_id) SELECT request_id, $1 FROM request_feature_links WHERE feature_id=$2 ON CONFLICT DO NOTHING",
      [targetId, sourceId],
    );
    await db().query("DELETE FROM request_feature_links WHERE feature_id=$1", [sourceId]);
    await db().query(
      "INSERT INTO project_feature_links(project_id, feature_id) SELECT project_id, $1 FROM project_feature_links WHERE feature_id=$2 ON CONFLICT DO NOTHING",
      [targetId, sourceId],
    );
    await db().query("DELETE FROM project_feature_links WHERE feature_id=$1", [sourceId]);
  } else {
    await db().query(
      "INSERT INTO project_request_links(project_id, request_id) SELECT $1, request_id FROM project_request_links WHERE project_id=$2 ON CONFLICT DO NOTHING",
      [targetId, sourceId],
    );
    await db().query("DELETE FROM project_request_links WHERE project_id=$1", [sourceId]);
    await db().query(
      "INSERT INTO project_feature_links(project_id, feature_id) SELECT $1, feature_id FROM project_feature_links WHERE project_id=$2 ON CONFLICT DO NOTHING",
      [targetId, sourceId],
    );
    await db().query("DELETE FROM project_feature_links WHERE project_id=$1", [sourceId]);
    // A merged project's tasks move to the survivor rather than staying
    // attached to the now-archived source row.
    await db().query("UPDATE project_tasks SET project_id=$1 WHERE project_id=$2", [targetId, sourceId]);
  }
  // github_story_links.linked_id has no FK to any entity table (confirmed: a
  // bare uuid column) — repointed the same way, generically across all three
  // mergeable tables.
  const linkedType = mergeLinkedType(table);
  await db().query(
    "INSERT INTO github_story_links(source_record_id, linked_type, linked_id) SELECT source_record_id, linked_type, $1 FROM github_story_links WHERE linked_type=$2 AND linked_id=$3 ON CONFLICT DO NOTHING",
    [targetId, linkedType, sourceId],
  );
  await db().query("DELETE FROM github_story_links WHERE linked_type=$1 AND linked_id=$2", [
    linkedType,
    sourceId,
  ]);

  await updateVersioned(
    (sql, values) => db().query(sql, values),
    table,
    sourceId,
    source.version,
    { merged_into_id: targetId, archived_at: new Date().toISOString() },
  );
  // No column on the survivor itself changes, but callers expect a version
  // number back the way updateVersioned/insertEntity both return one.
  return target.version;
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
  // Editing isn't meaningful for archive/delete/merge (there's no field value
  // to tweak, only the action itself) — always execute and store exactly what
  // was proposed, ignoring any client-supplied editedFields for these.
  const isLifecycle = proposal.action_type in LIFECYCLE_EXPECTED_ACTION;
  let finalValue: unknown = fields;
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
    } else if (isLifecycle) {
      const payload = proposal.proposed_value as
        | { action: "archive" | "delete"; entityTable: EntityTable }
        | { action: "merge"; entityTable: EntityTable; sourceId: string };
      finalValue = payload;
      const table = payload.entityTable;
      if (payload.action === "merge") {
        version = await executeMerge(table, proposal.target_id, payload.sourceId, input.workspaceId);
      } else {
        version = await updateVersioned(
          (sql, values) => db().query(sql, values),
          table,
          proposal.target_id,
          proposal.target_version,
          payload.action === "archive"
            ? { archived_at: new Date().toISOString() }
            : { deleted_at: new Date().toISOString() },
        );
      }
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
        JSON.stringify(finalValue),
        JSON.stringify({
          newVersion: version,
          edited: !isLifecycle && !!input.editedFields,
          createdId,
        }),
        createdId ?? null,
      ],
    );
    await audit(userId, "proposal.approved", {
      workspaceId: input.workspaceId,
      proposalId: input.proposalId,
      edited: !isLifecycle && !!input.editedFields,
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

const LIFECYCLE_LABEL_COLUMN: Record<EntityTable, string> = {
  backlog_requests: "title",
  roadmap_features: "name",
  projects: "name",
  project_tasks: "title",
};

// Backs the record picker in the archive/delete/merge UI: an id + display label
// for every still-active record of the chosen entity table, so a PM can pick
// which one they mean without typing a raw uuid.
export async function listWorkspaceRecords(
  userId: string,
  workspaceId: string,
  entityTable: EntityTable,
) {
  await requireMember(userId, workspaceId, "contributor");
  const label = LIFECYCLE_LABEL_COLUMN[entityTable];
  if (entityTable === "project_tasks") {
    const { rows } = await db().query(
      `SELECT t.id, t.title AS label FROM project_tasks t JOIN projects p ON p.id=t.project_id
       WHERE p.workspace_id=$1 AND t.archived_at IS NULL AND t.deleted_at IS NULL
       ORDER BY t.title`,
      [workspaceId],
    );
    return rows;
  }
  const { rows } = await db().query(
    `SELECT id, ${label} AS label FROM ${entityTable} WHERE workspace_id=$1
     AND archived_at IS NULL AND deleted_at IS NULL AND merged_into_id IS NULL
     ORDER BY ${label}`,
    [workspaceId],
  );
  return rows;
}

// Backs the "PM edits any field directly" UI (components/edit-record.tsx): the
// current values of exactly the fields lib/edit-actions.ts's EDIT_ACTIONS
// config can propose a change to, plus `version` (display/diffing only —
// createProposal re-reads the real version itself at propose time, same as
// every other field-change proposal; see its comment on why target_version is
// never trusted from the client). "contributor" minimum, same as
// listWorkspaceRecords — any workspace member may propose a change, not just
// a PM (only *approving* one is PM-gated).
export async function getWorkspaceRecord(
  userId: string,
  workspaceId: string,
  entityTable: EntityTable,
  id: string,
) {
  await requireMember(userId, workspaceId, "contributor");
  if (entityTable === "project_tasks") {
    const { rows } = await db().query(
      `SELECT t.id, t.title, t.description, t.owner_user_id AS "ownerUserId",
              t.due_date AS "dueDate", t.status, t.version
       FROM project_tasks t JOIN projects p ON p.id=t.project_id
       WHERE t.id=$1 AND p.workspace_id=$2 AND t.archived_at IS NULL AND t.deleted_at IS NULL`,
      [id, workspaceId],
    );
    if (!rows.length) throw Error("not_found");
    return rows[0];
  }
  if (entityTable === "backlog_requests") {
    const { rows } = await db().query(
      `SELECT id, title, status, assigned_pm_id AS "assignedPmId",
              confirmed_delivery_date AS "confirmedDeliveryDate", version
       FROM backlog_requests WHERE id=$1 AND workspace_id=$2
       AND archived_at IS NULL AND deleted_at IS NULL AND merged_into_id IS NULL`,
      [id, workspaceId],
    );
    if (!rows.length) throw Error("not_found");
    return rows[0];
  }
  if (entityTable === "roadmap_features") {
    const { rows } = await db().query(
      `SELECT id, name, status, priority, owner_user_id AS "ownerUserId",
              target_date AS "targetDate", version
       FROM roadmap_features WHERE id=$1 AND workspace_id=$2
       AND archived_at IS NULL AND deleted_at IS NULL AND merged_into_id IS NULL`,
      [id, workspaceId],
    );
    if (!rows.length) throw Error("not_found");
    return rows[0];
  }
  const { rows } = await db().query(
    `SELECT id, name, public_description AS "publicDescription",
            participating_teams AS "participatingTeams", status,
            owner_user_id AS "ownerUserId", target_date_start AS "targetDateStart",
            target_date_end AS "targetDateEnd", approved_summary AS "approvedSummary",
            public_next_actions AS "publicNextActions",
            private_commercial_notes AS "privateCommercialNotes", version
     FROM projects WHERE id=$1 AND workspace_id=$2
     AND archived_at IS NULL AND deleted_at IS NULL AND merged_into_id IS NULL`,
    [id, workspaceId],
  );
  if (!rows.length) throw Error("not_found");
  return rows[0];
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
