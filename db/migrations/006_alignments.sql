-- Alignments: meeting prep + present mode + immutable presented snapshots.
-- This is wholly new (no prior alignment concept existed). Additive only.

CREATE TABLE meeting_types (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 name text NOT NULL,
 slug text NOT NULL,
 description text,
 is_public boolean NOT NULL DEFAULT false,
 display_order integer NOT NULL DEFAULT 0,
 archived_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (workspace_id, slug)
);

-- PM-configurable team columns. Demo defaults (Nyx/Sol/Astra) are seeded by
-- application code on first workspace setup, never hardcoded in UI logic.
CREATE TABLE alignment_teams (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 name text NOT NULL,
 display_order integer NOT NULL DEFAULT 0,
 archived_at timestamptz,
 UNIQUE (workspace_id, name)
);

-- One per (meeting type, month). meeting_date is the specific date within that
-- month, nullable until confirmed — never invented.
CREATE TABLE meetings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 meeting_type_id uuid NOT NULL REFERENCES meeting_types(id),
 title text NOT NULL,
 meeting_month date NOT NULL,
 meeting_date date,
 status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','presented')),
 version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (meeting_type_id, meeting_month)
);

-- Claude may suggest an item be added (PRD A1: immediate draft); a PM must
-- explicitly accept it before it becomes a real alignment_items row — direct PM
-- adds never go through this table at all (no approval needed for a PM's own
-- intentional edit). Lighter than write_proposals/claimProposal on purpose: this
-- is a fully internal, reversible suggestion with no external system and no
-- conflict surface to re-validate against.
CREATE TABLE alignment_suggestions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 meeting_id uuid NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
 team_id uuid NOT NULL REFERENCES alignment_teams(id),
 proposed_item jsonb NOT NULL,
 status text NOT NULL DEFAULT 'suggested' CHECK (status IN ('suggested','dismissed','accepted')),
 created_at timestamptz NOT NULL DEFAULT now()
);

-- A selected highlight. Exactly one of source_feature_id/source_request_id/
-- source_project_id is set (or none, for a free-standing item); while the parent
-- meeting is 'draft', displayed content is resolved live as
-- "override ?? current linked-record value" (lib/alignment-resolve.ts) — this is
-- the entire mechanism for "approved updates flow into the current unpresented
-- alignment automatically": no sync job, no extra write, just a live read.
CREATE TABLE alignment_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 meeting_id uuid NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
 team_id uuid NOT NULL REFERENCES alignment_teams(id),
 source_feature_id uuid REFERENCES roadmap_features(id),
 source_request_id uuid REFERENCES backlog_requests(id),
 source_project_id uuid REFERENCES projects(id),
 title_override text,
 description_override text,
 status_label_override text,
 amount_value numeric,
 amount_currency text,
 display_order integer NOT NULL DEFAULT 0,
 added_via text NOT NULL DEFAULT 'pm' CHECK (added_via IN ('pm','claude_approved')),
 claude_suggestion_id uuid REFERENCES alignment_suggestions(id),
 added_by uuid REFERENCES app_users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (
   (CASE WHEN source_feature_id IS NOT NULL THEN 1 ELSE 0 END) +
   (CASE WHEN source_request_id IS NOT NULL THEN 1 ELSE 0 END) +
   (CASE WHEN source_project_id IS NOT NULL THEN 1 ELSE 0 END) <= 1
 )
);
CREATE INDEX alignment_items_meeting ON alignment_items(meeting_id, team_id, display_order);

-- Immutable "Mark as presented" content. sequence=1 is the original
-- presentation; an amendment inserts sequence+1 and flips is_current, never
-- rewriting an earlier row — the full history stays queryable by meeting_id.
CREATE TABLE alignment_snapshots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 meeting_id uuid NOT NULL REFERENCES meetings(id),
 sequence integer NOT NULL DEFAULT 1,
 content jsonb NOT NULL,
 public_payload jsonb,
 amendment_note text,
 is_current boolean NOT NULL DEFAULT true,
 presented_at timestamptz NOT NULL DEFAULT now(),
 presented_by uuid NOT NULL REFERENCES app_users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (meeting_id, sequence)
);
CREATE UNIQUE INDEX alignment_snapshots_current ON alignment_snapshots(meeting_id) WHERE is_current;
