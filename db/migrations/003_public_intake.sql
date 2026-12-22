-- Public (anonymous) request intake: rate limiting and PM-configurable routing rules.
-- Additive only; see 002_shared_workspace.sql for the shared entity tables this feeds.

-- app_users only ever stored email (001); a Project's public "owner" field (PRD §4)
-- needs a human display name that is never a raw email address. Nullable: no owner
-- name is shown publicly until the person (or an admin) sets one.
ALTER TABLE app_users ADD COLUMN display_name text;

-- If no PM-configured routing rule matches an intake's requesting team, the category
-- is never guessed — 'Uncategorized' is an honest flag for PM attention, distinct
-- from the 6 real categories a rule or a PM can actually choose.
ALTER TABLE backlog_requests DROP CONSTRAINT backlog_requests_category_check;
ALTER TABLE backlog_requests ADD CONSTRAINT backlog_requests_category_check
 CHECK (category IN ('Loyalty','Ordering','Admin','Waiter','Internal tools','POS','Uncategorized'));

-- The public form's optional "supporting links" field (PRD §6) had nowhere to land.
ALTER TABLE backlog_requests ADD COLUMN supporting_links text[] NOT NULL DEFAULT '{}';

-- Mirrors rate_limits (001) but keyed by a hashed IP bucket instead of user_id, since
-- anonymous submitters have no app_users row at all. The raw IP is never stored.
CREATE TABLE public_rate_limits (
 bucket_key text NOT NULL,
 operation text NOT NULL,
 bucket bigint NOT NULL,
 count integer NOT NULL,
 PRIMARY KEY (bucket_key, operation, bucket)
);

-- First matching rule (lowest priority value, case-insensitive team match, null
-- pattern = any team) wins; never hardcode individual PM assignments in code.
CREATE TABLE intake_routing_rules (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 requesting_team_pattern text,
 category text NOT NULL
   CHECK (category IN ('Loyalty','Ordering','Admin','Waiter','Internal tools','POS')),
 assignee_user_id uuid NOT NULL REFERENCES app_users(id),
 priority integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX intake_routing_rules_workspace ON intake_routing_rules(workspace_id, priority);

-- Fallback PM when no rule matches. Absence of a row (rather than inventing a PM)
-- means an intake lands unassigned with an audit flag for ops to notice.
CREATE TABLE intake_default_pm (
 workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
 assignee_user_id uuid NOT NULL REFERENCES app_users(id)
);
