-- GitHub Projects connector: per-project status-mapping configuration and
-- repository-discovery tracking. Additive only.

-- One row per GitHub Projects v2 board (Engineering, Design, ...). status_options
-- is refreshed every fetch (PMs can rename an option in GitHub's UI);
-- status_mapping is keyed by option id (never name) so a rename never silently
-- breaks the mapping. An option with no entry in status_mapping is "unmapped" —
-- its lifecycle stage is never guessed.
CREATE TABLE github_projects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_login text NOT NULL,
 project_number integer NOT NULL,
 project_node_id text NOT NULL UNIQUE,
 title text NOT NULL,
 status_field_id text,
 status_options jsonb NOT NULL DEFAULT '[]',
 status_mapping jsonb NOT NULL DEFAULT '{}',
 last_fetch_run_id uuid,
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (org_login, project_number)
);

-- Repos referenced by board items are discovered incrementally (no API lists them
-- up front) and probed for App access; app_installed=false surfaces a setup banner
-- rather than silently losing labels/comments for that repo's issues.
CREATE TABLE github_discovered_repositories (
 repository_id text PRIMARY KEY,
 name_with_owner text NOT NULL,
 first_seen_project_number integer NOT NULL,
 first_seen_at timestamptz NOT NULL DEFAULT now(),
 last_seen_at timestamptz NOT NULL DEFAULT now(),
 app_installed boolean NOT NULL DEFAULT false,
 last_probe_error text
);
