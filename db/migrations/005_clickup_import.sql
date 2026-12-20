-- ClickUp initial import + transitional sync. Additive only. This is a separate
-- workflow from the existing server/connectors/source-reader.ts ClickUp branch
-- (which reads a user's assigned tasks for AI suggestion generation) — import
-- brings whole lists into the shared schema as backlog_requests/roadmap_features/
-- projects records; that existing read path is untouched.

-- One row per ClickUp list a PM has configured for import. Nothing is imported
-- until status transitions from 'draft' to 'approved' (PRD S1: Initial ClickUp
-- import — Approval). status_mapping/field_mapping use the list's actual ClickUp
-- status strings/custom field ids, discovered via the API, never guessed.
CREATE TABLE clickup_import_configs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 team_id text NOT NULL,
 list_id text NOT NULL,
 list_name text NOT NULL,
 target_table text NOT NULL CHECK (target_table IN ('backlog_requests','roadmap_features','projects')),
 -- Required (and only meaningful) when target_table='projects' — never guessed.
 project_kind text CHECK (project_kind IN ('account_opportunity','partnership')),
 status_mapping jsonb NOT NULL DEFAULT '{}',
 field_mapping jsonb NOT NULL DEFAULT '{}',
 status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','importing','active','paused')),
 approved_by uuid REFERENCES app_users(id),
 approved_at timestamptz,
 created_by uuid NOT NULL REFERENCES app_users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (team_id, list_id)
);

-- The authoritative "this ClickUp task became this app record" link, keyed by the
-- stable ClickUp task id so re-running import is idempotent (never a duplicate
-- record for the same task). app_record_id is polymorphic (its table is
-- import_config.target_table), same pattern as github_story_links.linked_id.
CREATE TABLE clickup_task_links (
 import_config_id uuid NOT NULL REFERENCES clickup_import_configs(id) ON DELETE CASCADE,
 clickup_task_id text NOT NULL,
 app_record_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (import_config_id, clickup_task_id)
);
CREATE INDEX clickup_task_links_app_record ON clickup_task_links(app_record_id);

-- Three-way sync baseline per mapped field, so a later sync can tell "ClickUp
-- changed and nothing else touched it" apart from "both sides changed" without
-- flagging a false conflict when they happened to converge on the same value.
CREATE TABLE clickup_sync_state (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 import_config_id uuid NOT NULL REFERENCES clickup_import_configs(id) ON DELETE CASCADE,
 clickup_task_id text NOT NULL,
 app_record_id uuid NOT NULL,
 app_field text NOT NULL,
 last_synced_clickup_value jsonb,
 last_synced_app_value jsonb,
 last_synced_at timestamptz NOT NULL DEFAULT now(),
 conflict_status text NOT NULL DEFAULT 'none' CHECK (conflict_status IN ('none','pending_review','resolved')),
 UNIQUE (import_config_id, clickup_task_id, app_field)
);
CREATE INDEX clickup_sync_state_conflicts ON clickup_sync_state(import_config_id, conflict_status);
