-- Record merge/archive/delete (action matrix L5/L6/M1/M2). Additive only.
--
-- "Delete" is deliberately implemented as a second soft marker, never a real
-- DELETE: an actual DELETE on projects/roadmap_features/backlog_requests would
-- silently cascade-delete project_tasks (ON DELETE CASCADE below) and leave
-- orphaned references in github_story_links.linked_id and proposals.target_id
-- (neither has an FK to these tables at all), directly contradicting the
-- system's "record their history" / "retain history and links" principle
-- (product-os-prd.md's action matrix, L6/M2). Both archived_at and deleted_at
-- only ever hide a row from default/public queries; the row and every link to
-- it stays intact.
--
-- Merge keeps the source row (for history/audit integrity) but flags it
-- merged_into_id -> the survivor and archives it; server/approval-engine.ts's
-- merge execution repoints every link table so the survivor keeps the union of
-- both records' connections. project_tasks has no merged_into_id: tasks aren't
-- independently mergeable, they move with their project instead (see the
-- `UPDATE project_tasks SET project_id=...` step in that same execution path).

ALTER TABLE backlog_requests ADD COLUMN archived_at timestamptz;
ALTER TABLE backlog_requests ADD COLUMN deleted_at timestamptz;
ALTER TABLE backlog_requests ADD COLUMN merged_into_id uuid REFERENCES backlog_requests(id);

ALTER TABLE roadmap_features ADD COLUMN archived_at timestamptz;
ALTER TABLE roadmap_features ADD COLUMN deleted_at timestamptz;
ALTER TABLE roadmap_features ADD COLUMN merged_into_id uuid REFERENCES roadmap_features(id);

ALTER TABLE projects ADD COLUMN archived_at timestamptz;
ALTER TABLE projects ADD COLUMN deleted_at timestamptz;
ALTER TABLE projects ADD COLUMN merged_into_id uuid REFERENCES projects(id);

ALTER TABLE project_tasks ADD COLUMN archived_at timestamptz;
ALTER TABLE project_tasks ADD COLUMN deleted_at timestamptz;
