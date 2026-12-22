-- Saved views (PRD §12, PM-specific): a PM can save the current filter/search
-- query string for the backlog, projects, or roadmap page under a name and
-- reapply it later from a dropdown. Scoped to one user, not shared workspace-
-- wide — "PM-specific" per the PRD, not a shared/workspace default view.
-- Additive only.

CREATE TABLE saved_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  user_id uuid NOT NULL REFERENCES app_users(id),
  page text NOT NULL CHECK (page IN ('backlog', 'projects', 'roadmap')),
  name text NOT NULL,
  query_string text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, page, name)
);
CREATE INDEX saved_views_user_page ON saved_views(user_id, page);
