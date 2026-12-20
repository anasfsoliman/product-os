import "server-only";
import { z } from "zod";
import { db, audit } from "../db.ts";
import { token } from "./oauth.ts";
import { jsonFetch } from "../http.ts";
import { requireMember } from "../workspace-auth.ts";
import { REQUEST_STATUS, FEATURE_STATUS, PROJECT_STATUS } from "../../lib/proposal-types.ts";

const BASE = "https://api.clickup.com/api/v2";

// ClickUp's own convention: the raw access token as the Authorization header
// value, never a "Bearer " prefix — matches server/connectors/source-reader.ts's
// existing clickup branch exactly.
async function clickupGet(user: string, path: string) {
  const access = await token(user, "clickup");
  return jsonFetch(BASE + path, { headers: { Authorization: access } }, "clickup");
}

export async function listSpaces(user: string, teamId: string) {
  const data = await clickupGet(user, `/team/${teamId}/space`);
  return (data.spaces || []) as { id: string; name: string }[];
}
export async function listFolders(user: string, spaceId: string) {
  const data = await clickupGet(user, `/space/${spaceId}/folder`);
  return (data.folders || []) as {
    id: string;
    name: string;
    lists: { id: string; name: string }[];
  }[];
}
export async function listFolderlessLists(user: string, spaceId: string) {
  const data = await clickupGet(user, `/space/${spaceId}/list`);
  return (data.lists || []) as { id: string; name: string }[];
}
export async function listFields(user: string, listId: string) {
  const data = await clickupGet(user, `/list/${listId}/field`);
  return (data.fields || []) as any[];
}
export async function listStatuses(user: string, listId: string) {
  const data = await clickupGet(user, `/list/${listId}`);
  return (data.statuses || []) as {
    status: string;
    color: string;
    orderindex: number;
    type: string;
  }[];
}

const STATUS_ENUM: Record<string, z.ZodTypeAny> = {
  backlog_requests: REQUEST_STATUS,
  roadmap_features: FEATURE_STATUS,
  projects: PROJECT_STATUS,
};

// field_mapping's appField values become raw SQL column names at import time —
// they MUST be validated against an exact allowlist of real, mutable columns on
// that target table (never derived from the request), or a crafted field_mapping
// would be a SQL-injection vector through the identifier position. 'status' is
// deliberately excluded here: it only ever comes from status_mapping.
const ALLOWED_FIELD_COLUMNS: Record<string, Set<string>> = {
  backlog_requests: new Set([
    "title", "requester_name", "requesting_team", "category", "problem",
    "expected_outcome", "client_or_brand", "requested_deadline", "deadline_reason",
  ]),
  roadmap_features: new Set(["name", "description", "priority", "target_date"]),
  projects: new Set([
    "name", "kind", "account_or_partner", "public_description", "participating_teams",
  ]),
};

const DraftConfigInput = z
  .object({
    workspaceId: z.string().uuid(),
    teamId: z.string().min(1),
    listId: z.string().min(1),
    listName: z.string().min(1),
    targetTable: z.enum(["backlog_requests", "roadmap_features", "projects"]),
    // Required when targetTable is "projects" (checked below) — never guessed.
    projectKind: z.enum(["account_opportunity", "partnership"]).optional(),
    statusMapping: z.record(z.string(), z.string()),
    fieldMapping: z
      .record(
        z.string(),
        z.object({
          appField: z.string(),
          optionMap: z.record(z.string(), z.string()).optional(),
        }),
      )
      .default({}),
  })
  .strict();

// A PM configures the mapping before anything is imported (draft). Validates
// every mapped status against the app's real lifecycle for that target table and
// every mapped field against a fixed column allowlist — never an invented status
// string or an arbitrary SQL identifier.
export async function saveDraftImportConfig(user: string, body: unknown) {
  const input = DraftConfigInput.parse(body);
  if (input.targetTable === "projects" && !input.projectKind)
    throw Error("invalid_request");
  await requireMember(user, input.workspaceId, "pm");
  const statusEnum = STATUS_ENUM[input.targetTable];
  for (const status of Object.values(input.statusMapping)) statusEnum.parse(status);
  const allowedColumns = ALLOWED_FIELD_COLUMNS[input.targetTable];
  for (const map of Object.values(input.fieldMapping))
    if (!allowedColumns.has(map.appField)) throw Error("invalid_request");
  const { rows } = await db().query(
    `INSERT INTO clickup_import_configs(workspace_id,team_id,list_id,list_name,target_table,project_kind,status_mapping,field_mapping,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (team_id,list_id) DO UPDATE SET
       list_name=EXCLUDED.list_name, target_table=EXCLUDED.target_table,
       project_kind=EXCLUDED.project_kind,
       status_mapping=EXCLUDED.status_mapping, field_mapping=EXCLUDED.field_mapping,
       updated_at=now()
     WHERE clickup_import_configs.status='draft'
     RETURNING id,status`,
    [
      input.workspaceId,
      input.teamId,
      input.listId,
      input.listName,
      input.targetTable,
      input.projectKind ?? null,
      JSON.stringify(input.statusMapping),
      JSON.stringify(input.fieldMapping),
      user,
    ],
  );
  if (!rows.length) throw Error("conflict");
  return { id: rows[0].id, status: rows[0].status };
}

export async function paginateTasks(user: string, listId: string) {
  const tasks: any[] = [];
  for (let page = 0; page < 200; page++) {
    const data = await clickupGet(
      user,
      `/list/${listId}/task?page=${page}&include_closed=true`,
    );
    tasks.push(...(data.tasks || []));
    if (data.last_page) break;
  }
  return tasks;
}

// appField values were already validated against ALLOWED_FIELD_COLUMNS at
// config-save time (saveDraftImportConfig); re-checked here too, defensively,
// since this is the function that actually builds SQL identifiers from them.
export function mappedFields(
  task: any,
  targetTable: string,
  fieldMapping: Record<string, { appField: string; optionMap?: Record<string, string> }>,
) {
  const allowed = ALLOWED_FIELD_COLUMNS[targetTable];
  const fields: Record<string, unknown> = {};
  for (const customField of task.custom_fields || []) {
    const map = fieldMapping[customField.id];
    if (!map || !allowed.has(map.appField)) continue;
    const raw = customField.value;
    fields[map.appField] = map.optionMap ? (map.optionMap[raw] ?? raw) : raw;
  }
  return fields;
}

const TITLE_COLUMN: Record<string, string> = {
  backlog_requests: "title",
  roadmap_features: "name",
  projects: "name",
};

// Fields the app requires but ClickUp tasks don't cleanly provide: an honest
// "imported" placeholder, never a fabricated identity (PRD: never invent a
// requester/team/category).
function requiredDefaults(targetTable: string, fields: Record<string, unknown>) {
  if (targetTable !== "backlog_requests") return {};
  return {
    requester_name: fields.requester_name ?? "Imported from ClickUp",
    requesting_team: fields.requesting_team ?? "Unknown",
    category: fields.category ?? "Uncategorized",
    origin: "pm_created",
  };
}

// Initial import: approval-gated (PRD S1). Paginates the whole list (fixing the
// existing suggestion-generation ClickUp path's first-page/20-task cap), and is
// idempotent via clickup_task_links keyed by the stable ClickUp task id — a
// re-run (retry, or re-approving) upserts in place rather than duplicating.
export async function approveAndRunImport(user: string, configId: string) {
  const { rows: configRows } = await db().query(
    "SELECT * FROM clickup_import_configs WHERE id=$1",
    [configId],
  );
  const config = configRows[0];
  if (!config) throw Error("not_found");
  await requireMember(user, config.workspace_id, "pm");
  const claimed = await db().query(
    "UPDATE clickup_import_configs SET status='approved', approved_by=$2, approved_at=now() WHERE id=$1 AND status='draft'",
    [configId, user],
  );
  if (!claimed.rowCount) throw Error("conflict");
  await db().query("UPDATE clickup_import_configs SET status='importing' WHERE id=$1", [
    configId,
  ]);
  const { rows: runRows } = await db().query(
    "INSERT INTO fetch_runs(user_id,provider,triggered_by,status) VALUES($1,'clickup','manual_source','running') RETURNING id",
    [user],
  );
  const runId = runRows[0].id;
  let imported = 0;
  try {
    const tasks = await paginateTasks(user, config.list_id);
    const titleCol = TITLE_COLUMN[config.target_table];
    for (const task of tasks) {
      const existing = await db().query(
        "SELECT app_record_id FROM clickup_task_links WHERE import_config_id=$1 AND clickup_task_id=$2",
        [configId, task.id],
      );
      const status = config.status_mapping[task.status?.status] ?? null;
      const fields = mappedFields(task, config.target_table, config.field_mapping);
      let appRecordId: string;
      if (existing.rows.length) {
        appRecordId = existing.rows[0].app_record_id;
      } else {
        const insertFields: Record<string, unknown> = {
          [titleCol]: task.name,
          workspace_id: config.workspace_id,
          ...(status ? { status } : {}),
          ...(config.target_table === "projects" ? { kind: config.project_kind } : {}),
          ...requiredDefaults(config.target_table, fields),
          ...fields,
        };
        const cols = Object.keys(insertFields);
        const { rows } = await db().query(
          `INSERT INTO ${config.target_table}(${cols.join(",")}) VALUES(${cols.map((_, i) => "$" + (i + 1)).join(",")}) RETURNING id`,
          cols.map((c) => insertFields[c]),
        );
        appRecordId = rows[0].id;
        await db().query(
          "INSERT INTO clickup_task_links(import_config_id,clickup_task_id,app_record_id) VALUES($1,$2,$3)",
          [configId, task.id, appRecordId],
        );
      }
      // Seed the three-way sync baseline so the very next transitional sync
      // compares against "what we just imported", not an empty baseline.
      const seeded: [string, unknown][] = [["status", status], ...Object.entries(fields)];
      for (const [field, value] of seeded) {
        await db().query(
          `INSERT INTO clickup_sync_state(import_config_id,clickup_task_id,app_record_id,app_field,last_synced_clickup_value,last_synced_app_value)
           VALUES($1,$2,$3,$4,$5,$5)
           ON CONFLICT (import_config_id,clickup_task_id,app_field) DO UPDATE SET
             last_synced_clickup_value=EXCLUDED.last_synced_clickup_value,
             last_synced_app_value=EXCLUDED.last_synced_app_value, last_synced_at=now()`,
          [configId, task.id, appRecordId, field, JSON.stringify(value)],
        );
      }
      imported++;
    }
    await db().query(
      "UPDATE clickup_import_configs SET status='active' WHERE id=$1",
      [configId],
    );
    await db().query(
      "UPDATE fetch_runs SET status='succeeded', items_fetched=$2, finished_at=now() WHERE id=$1",
      [runId, imported],
    );
    await audit(user, "clickup.import.completed", { configId, imported });
    return { imported, status: "active" };
  } catch (e) {
    await db().query(
      "UPDATE fetch_runs SET status='failed', items_fetched=$2, error=$3, finished_at=now() WHERE id=$1",
      [runId, imported, e instanceof Error ? e.message : "operation_failed"],
    );
    throw e;
  }
}

export async function listImportConfigs(workspaceId: string) {
  const { rows } = await db().query(
    "SELECT id,team_id,list_id,list_name,target_table,project_kind,status,approved_by,approved_at FROM clickup_import_configs WHERE workspace_id=$1 ORDER BY created_at DESC",
    [workspaceId],
  );
  return rows;
}
