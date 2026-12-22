-- Phase 1 foundation for the shared product-operations workspace: membership/roles,
-- durable relational backlog/feature/project/task entities, a generalized approval
-- proposal table, and fetch-run tracking. Additive only: 001_private_workspace.sql
-- is never edited. Existing workspace_state/connections/suggestions/write_proposals/
-- audit_events/rate_limits keep working unchanged except the two narrow ALTERs below.

-- The old "Notion owns tasks, never store accepted tasks here" restriction conflicts
-- with native Product OS task ownership and is removed. The relational task model
-- below (project_tasks) is the new system of record for tasks, not this JSON blob.
ALTER TABLE workspace_state DROP CONSTRAINT no_accepted_tasks;

ALTER TABLE connections DROP CONSTRAINT connections_provider_check;
ALTER TABLE connections ADD CONSTRAINT connections_provider_check
 CHECK (provider IN ('notion','clickup','readai','gmail','github'));

CREATE TABLE workspaces (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL,
 owner_user_id uuid NOT NULL REFERENCES app_users(id),
 created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE workspace_members (
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 role text NOT NULL CHECK (role IN ('admin','pm','contributor')),
 invited_by uuid REFERENCES app_users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX workspace_members_user ON workspace_members(user_id);

-- Backfill: every existing user becomes admin of their own workspace, so today's
-- single-tenant behavior is unchanged until someone is explicitly invited elsewhere.
INSERT INTO workspaces(id, name, owner_user_id)
 SELECT gen_random_uuid(), email, id FROM app_users;
INSERT INTO workspace_members(workspace_id, user_id, role)
 SELECT w.id, w.owner_user_id, 'admin' FROM workspaces w;

CREATE SEQUENCE backlog_request_reference_seq;

CREATE TABLE backlog_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 reference text NOT NULL UNIQUE
   DEFAULT ('REQ-' || lpad(nextval('backlog_request_reference_seq')::text, 6, '0')),
 title text NOT NULL,
 requester_name text NOT NULL,
 requesting_team text NOT NULL,
 category text NOT NULL
   CHECK (category IN ('Loyalty','Ordering','Admin','Waiter','Internal tools','POS')),
 additional_categories text[] NOT NULL DEFAULT '{}',
 problem text NOT NULL DEFAULT '',
 expected_outcome text NOT NULL DEFAULT '',
 client_or_brand text,
 requested_deadline date,
 deadline_reason text,
 origin text NOT NULL DEFAULT 'public_form' CHECK (origin IN ('public_form','pm_created')),
 assigned_pm_id uuid REFERENCES app_users(id),
 status text NOT NULL DEFAULT 'Pending alignment' CHECK (status IN (
   'Pending alignment','Pending estimation','Pending timeline','Planned',
   'In progress (design)','In progress (tech)','In testing','Ready for release',
   'In release','Delivered'
 )),
 estimate_design_days numeric,
 estimate_engineering_days numeric,
 estimate_design_na boolean NOT NULL DEFAULT false,
 estimate_engineering_na boolean NOT NULL DEFAULT false,
 estimate_confirmed boolean NOT NULL DEFAULT false,
 confirmed_delivery_date date,
 created_by uuid REFERENCES app_users(id),
 version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX backlog_requests_workspace ON backlog_requests(workspace_id, status);

CREATE TABLE roadmap_features (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 name text NOT NULL,
 description text NOT NULL DEFAULT '',
 owner_user_id uuid REFERENCES app_users(id),
 priority text,
 target_date date,
 confirmed_target_date date,
 status text NOT NULL DEFAULT 'Pending estimation' CHECK (status IN (
   'Pending estimation','Pending timeline','Planned','In progress (design)',
   'In progress (tech)','In testing','Ready for release','In release','Delivered'
 )),
 estimate_design_days numeric,
 estimate_engineering_days numeric,
 estimate_design_na boolean NOT NULL DEFAULT false,
 estimate_engineering_na boolean NOT NULL DEFAULT false,
 estimate_confirmed boolean NOT NULL DEFAULT false,
 published_summary text,
 published_team_info text,
 blockers text,
 risks text,
 -- Thin shadow pointing back into the owner's existing workspace_state.data.features[]
 -- blob (lib/domain.ts Feature.id). Full nested PRD/story/decision content keeps living
 -- there; this row only carries the cross-cutting fields other PMs/approvals need.
 domain_feature_owner_id uuid REFERENCES app_users(id),
 domain_feature_id text,
 version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (domain_feature_owner_id, domain_feature_id)
);
CREATE INDEX roadmap_features_workspace ON roadmap_features(workspace_id, status);

CREATE TABLE projects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 name text NOT NULL,
 kind text NOT NULL CHECK (kind IN ('account_opportunity','partnership')),
 account_or_partner text,
 public_description text,
 owner_user_id uuid REFERENCES app_users(id),
 participating_teams text[] NOT NULL DEFAULT '{}',
 status text NOT NULL DEFAULT 'Unaddressed'
   CHECK (status IN ('Unaddressed','In discussion','In progress','Blocked','On hold','Live')),
 approved_summary text,
 public_next_actions text[] NOT NULL DEFAULT '{}',
 target_date_start date,
 target_date_end date,
 private_commercial_notes text,
 version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX projects_workspace ON projects(workspace_id, status);

CREATE TABLE project_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 title text NOT NULL,
 description text NOT NULL DEFAULT '',
 owner_user_id uuid REFERENCES app_users(id),
 due_date date,
 status text NOT NULL DEFAULT 'To do' CHECK (status IN ('To do','In progress','Done')),
 links text[] NOT NULL DEFAULT '{}',
 version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX project_tasks_project ON project_tasks(project_id, status);

-- Private by default: owner-scoped, no workspace_id column at all, so no admin/PM
-- role check can ever select another user's private row (see server/workspace-auth.ts).
-- A record becomes visible for shared review only by flipping visibility to 'shared'.
CREATE TABLE source_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 provider text NOT NULL CHECK (provider IN ('gmail','readai','github','clickup','notion','manual')),
 external_id text NOT NULL,
 title text NOT NULL,
 excerpt text NOT NULL DEFAULT '',
 url text,
 occurred_at timestamptz,
 visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','shared')),
 shared_by uuid REFERENCES app_users(id),
 shared_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (owner_user_id, provider, external_id)
);
CREATE INDEX source_records_owner_visibility ON source_records(owner_user_id, visibility);

CREATE TABLE request_feature_links (
 request_id uuid NOT NULL REFERENCES backlog_requests(id) ON DELETE CASCADE,
 feature_id uuid NOT NULL REFERENCES roadmap_features(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (request_id, feature_id)
);
CREATE TABLE project_request_links (
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 request_id uuid NOT NULL REFERENCES backlog_requests(id) ON DELETE CASCADE,
 PRIMARY KEY (project_id, request_id)
);
CREATE TABLE project_feature_links (
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 feature_id uuid NOT NULL REFERENCES roadmap_features(id) ON DELETE CASCADE,
 PRIMARY KEY (project_id, feature_id)
);
-- Links a GitHub story (a source_records row, provider='github') to the records it
-- relates to, without ever copying the story into several independent records.
CREATE TABLE github_story_links (
 source_record_id uuid NOT NULL REFERENCES source_records(id) ON DELETE CASCADE,
 linked_type text NOT NULL CHECK (linked_type IN ('request','feature','project')),
 linked_id uuid NOT NULL,
 PRIMARY KEY (source_record_id, linked_type, linked_id)
);

CREATE TABLE fetch_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 provider text NOT NULL,
 triggered_by text NOT NULL DEFAULT 'manual_source'
   CHECK (triggered_by IN ('scheduled','manual_all','manual_source')),
 status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','succeeded','failed','partial')),
 items_fetched integer NOT NULL DEFAULT 0,
 coverage jsonb NOT NULL DEFAULT '{}',
 error text,
 started_at timestamptz NOT NULL DEFAULT now(),
 finished_at timestamptz
);
CREATE INDEX fetch_runs_user_provider ON fetch_runs(user_id, provider, started_at DESC);

-- Generalized, workspace-shared approval queue. Kept separate from the existing
-- per-user encrypted write_proposals (which keeps serving the private Notion-task
-- flow unchanged): that table's payload is opaque ciphertext by design, while this
-- one needs queryable target_table/target_id/status/public_fields_affected for
-- cross-PM visibility and dependency resolution. action_type/proposed_value shapes
-- are validated in TS via lib/proposal-types.ts, keyed by lib/action-registry.ts.
CREATE TABLE proposals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 batch_id uuid,
 action_type text NOT NULL,
 target_table text NOT NULL,
 target_id uuid,
 target_version integer,
 current_value jsonb NOT NULL DEFAULT '{}',
 proposed_value jsonb NOT NULL,
 public_fields_affected text[] NOT NULL DEFAULT '{}',
 evidence jsonb NOT NULL DEFAULT '[]',
 idempotency_key text NOT NULL,
 depends_on uuid[] NOT NULL DEFAULT '{}',
 status text NOT NULL DEFAULT 'pending' CHECK (status IN (
   'pending','executing','succeeded','conflict','uncertain','stale_target','cancelled','dismissed'
 )),
 created_by uuid NOT NULL REFERENCES app_users(id),
 approved_by uuid REFERENCES app_users(id),
 approved_at timestamptz,
 result jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
 UNIQUE (workspace_id, idempotency_key)
);
CREATE INDEX proposals_workspace_status ON proposals(workspace_id, status);
CREATE INDEX proposals_target ON proposals(target_table, target_id);
