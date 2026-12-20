import "server-only";
import { db, audit } from "./db.ts";
import { digest } from "./crypto.ts";
import { classifySync } from "../lib/clickup-sync-classify.ts";
import { updateVersioned, type EntityTable } from "./concurrency.ts";
import { paginateTasks, mappedFields } from "./connectors/clickup-import.ts";

// Plain descriptive text — safe to auto-apply on a clean sync. Everything else
// (status, category, requester/team identity, priority, kind, account/partner,
// participating teams, title/name) is a semantic classification and always goes
// through the approval queue instead, regardless of conflict state.
const NON_SEMANTIC_FIELDS = new Set([
  "description", "problem", "expected_outcome", "public_description",
  "client_or_brand", "deadline_reason",
]);

const ACTION_TYPE_BY_TABLE: Record<string, string> = {
  backlog_requests: "request.field_change",
  roadmap_features: "feature.field_change",
  projects: "project.brief_change",
};
const LINKED_TYPE_BY_TABLE: Record<string, string> = {
  backlog_requests: "request",
  roadmap_features: "feature",
  projects: "project",
};

async function upsertSyncState(
  configId: string,
  taskId: string,
  appRecordId: string,
  field: string,
  clickupValue: unknown,
  appValue: unknown,
) {
  await db().query(
    `INSERT INTO clickup_sync_state(import_config_id,clickup_task_id,app_record_id,app_field,last_synced_clickup_value,last_synced_app_value)
     VALUES($1,$2,$3,$4,$5,$6)
     ON CONFLICT (import_config_id,clickup_task_id,app_field) DO UPDATE SET
       last_synced_clickup_value=EXCLUDED.last_synced_clickup_value,
       last_synced_app_value=EXCLUDED.last_synced_app_value, last_synced_at=now(),
       conflict_status='none'`,
    [configId, taskId, appRecordId, field, JSON.stringify(clickupValue), JSON.stringify(appValue)],
  );
}

// A semantic field that is otherwise a clean sync (ClickUp changed, nothing else
// touched it) still never auto-applies — it becomes a normal approval-queue
// proposal instead, idempotent per (workspace, task, field, value) so repeated
// sync runs don't pile up duplicate pending proposals for the same change.
async function proposeSemanticSync(
  user: string,
  workspaceId: string,
  targetTable: string,
  appRecordId: string,
  version: number,
  field: string,
  currentValue: unknown,
  proposedValue: unknown,
  taskId: string,
  configId: string,
) {
  const idempotencyKey =
    "clickup-sync:" + configId + ":" + taskId + ":" + field + ":" +
    digest(JSON.stringify(proposedValue));
  await db().query(
    `INSERT INTO proposals(workspace_id,action_type,target_table,target_id,target_version,current_value,proposed_value,public_fields_affected,evidence,idempotency_key,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,'{}',$8,$9,$10)
     ON CONFLICT (workspace_id, idempotency_key) DO NOTHING`,
    [
      workspaceId,
      ACTION_TYPE_BY_TABLE[targetTable],
      targetTable,
      appRecordId,
      version,
      JSON.stringify({ [field]: currentValue }),
      JSON.stringify({ [field]: proposedValue }),
      JSON.stringify([{ date: new Date().toISOString() }]),
      idempotencyKey,
      user,
    ],
  );
}

// Transitional sync (PRD S5: immediate if non-conflicting, never story updates).
// Only touches tasks already linked by a prior import — a brand-new ClickUp task
// since the import is out of scope for sync (it has no app record to reconcile
// against yet).
export async function runTransitionalSync(user: string, configId: string) {
  const { rows: configRows } = await db().query(
    "SELECT * FROM clickup_import_configs WHERE id=$1 AND status='active'",
    [configId],
  );
  const config = configRows[0];
  if (!config) throw Error("not_found");
  const tasks = await paginateTasks(user, config.list_id);
  let applied = 0,
    flagged = 0,
    proposed = 0;
  for (const task of tasks) {
    const link = await db().query(
      "SELECT app_record_id FROM clickup_task_links WHERE import_config_id=$1 AND clickup_task_id=$2",
      [configId, task.id],
    );
    if (!link.rows.length) continue;
    const appRecordId = link.rows[0].app_record_id;

    // GitHub is the sole source of truth for story status — excluded from
    // ClickUp sync even against a misconfigured status_mapping (defense in
    // depth; saveDraftImportConfig doesn't forbid mapping status, since most
    // records legitimately have no GitHub story at all).
    const githubLinked = await db().query(
      "SELECT 1 FROM github_story_links WHERE linked_type=$1 AND linked_id=$2",
      [LINKED_TYPE_BY_TABLE[config.target_table], appRecordId],
    );
    const status = config.status_mapping[task.status?.status] ?? null;
    const fields = mappedFields(task, config.target_table, config.field_mapping);
    const candidates: [string, unknown][] = [
      ...(status !== null && !githubLinked.rows.length
        ? ([["status", status]] as [string, unknown][])
        : []),
      ...Object.entries(fields),
    ];

    for (const [field, clickupNow] of candidates) {
      const state = await db().query(
        "SELECT last_synced_clickup_value, last_synced_app_value FROM clickup_sync_state WHERE import_config_id=$1 AND clickup_task_id=$2 AND app_field=$3",
        [configId, task.id, field],
      );
      const lastClickup = state.rows[0]?.last_synced_clickup_value ?? null;
      const lastApp = state.rows[0]?.last_synced_app_value ?? null;
      const current = await db().query(
        `SELECT ${field}, version FROM ${config.target_table} WHERE id=$1`,
        [appRecordId],
      );
      if (!current.rows.length) continue;
      const appNow = current.rows[0][field] ?? null;
      const cls = classifySync(lastClickup, lastApp, clickupNow, appNow);
      if (cls === "no_change") continue;
      if (cls === "converged") {
        await upsertSyncState(configId, task.id, appRecordId, field, clickupNow, appNow);
        continue;
      }
      if (cls === "conflict") {
        await db().query(
          "UPDATE clickup_sync_state SET conflict_status='pending_review', last_synced_at=now() WHERE import_config_id=$1 AND clickup_task_id=$2 AND app_field=$3",
          [configId, task.id, field],
        );
        flagged++;
        continue;
      }
      // clean_sync: ClickUp changed, nothing else touched it.
      if (NON_SEMANTIC_FIELDS.has(field)) {
        await updateVersioned(
          (sql, values) => db().query(sql, values),
          config.target_table as EntityTable,
          appRecordId,
          current.rows[0].version,
          { [field]: clickupNow },
        );
        await upsertSyncState(configId, task.id, appRecordId, field, clickupNow, clickupNow);
        applied++;
      } else {
        await proposeSemanticSync(
          user,
          config.workspace_id,
          config.target_table,
          appRecordId,
          current.rows[0].version,
          field,
          appNow,
          clickupNow,
          task.id,
          configId,
        );
        proposed++;
      }
    }
  }
  await audit(user, "clickup.sync.completed", { configId, applied, flagged, proposed });
  return { applied, flagged, proposed };
}

export async function listConflicts(workspaceId: string, configId: string) {
  const { rows } = await db().query(
    `SELECT cs.id, cs.clickup_task_id, cs.app_record_id, cs.app_field,
            cs.last_synced_clickup_value, cs.last_synced_app_value
     FROM clickup_sync_state cs
     JOIN clickup_import_configs c ON c.id = cs.import_config_id
     WHERE c.id = $2 AND c.workspace_id = $1 AND cs.conflict_status = 'pending_review'
     ORDER BY cs.last_synced_at DESC`,
    [workspaceId, configId],
  );
  return rows;
}

// PM resolution: keep the app's current value (just clears the flag and bumps
// the baseline so it stops re-triggering) or accept ClickUp's value (goes
// through the exact same clean-sync/semantic-proposal path a non-conflicting
// change would, never a silent overwrite on either side).
export async function resolveConflict(
  user: string,
  conflictId: string,
  resolution: "keep_app" | "accept_clickup",
) {
  const { rows } = await db().query(
    `SELECT cs.*, c.target_table, c.workspace_id
     FROM clickup_sync_state cs JOIN clickup_import_configs c ON c.id = cs.import_config_id
     WHERE cs.id=$1 AND cs.conflict_status='pending_review'`,
    [conflictId],
  );
  const row = rows[0];
  if (!row) throw Error("not_found");
  if (resolution === "keep_app") {
    const current = await db().query(
      `SELECT ${row.app_field} FROM ${row.target_table} WHERE id=$1`,
      [row.app_record_id],
    );
    await upsertSyncState(
      row.import_config_id,
      row.clickup_task_id,
      row.app_record_id,
      row.app_field,
      row.last_synced_clickup_value,
      current.rows[0]?.[row.app_field] ?? null,
    );
  } else {
    if (NON_SEMANTIC_FIELDS.has(row.app_field)) {
      const current = await db().query(
        `SELECT version FROM ${row.target_table} WHERE id=$1`,
        [row.app_record_id],
      );
      await updateVersioned(
        (sql, values) => db().query(sql, values),
        row.target_table as EntityTable,
        row.app_record_id,
        current.rows[0].version,
        { [row.app_field]: row.last_synced_clickup_value },
      );
      await upsertSyncState(
        row.import_config_id,
        row.clickup_task_id,
        row.app_record_id,
        row.app_field,
        row.last_synced_clickup_value,
        row.last_synced_clickup_value,
      );
    } else {
      const current = await db().query(
        `SELECT ${row.app_field}, version FROM ${row.target_table} WHERE id=$1`,
        [row.app_record_id],
      );
      await proposeSemanticSync(
        user,
        row.workspace_id,
        row.target_table,
        row.app_record_id,
        current.rows[0].version,
        row.app_field,
        current.rows[0][row.app_field],
        row.last_synced_clickup_value,
        row.clickup_task_id,
        row.import_config_id,
      );
    }
  }
  await db().query(
    "UPDATE clickup_sync_state SET conflict_status='resolved' WHERE id=$1",
    [conflictId],
  );
  await audit(user, "clickup.conflict.resolved", { conflictId, resolution });
  return { resolved: true };
}
