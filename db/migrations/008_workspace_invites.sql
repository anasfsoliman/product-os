-- Workspace membership invitations. Without this, a user signing in always
-- gets their own brand-new workspace (server/workspace-auth.ts's
-- ensureOwnWorkspace) — there was no way to actually invite a second PM into
-- an EXISTING shared workspace, which is the whole premise of this product.
-- Additive only.

-- A pending invite, keyed by email rather than a user id, because the
-- invitee may never have signed in yet (no app_users row exists for them).
-- Consumed (deleted) the moment that email next signs in — see
-- server/workspace-auth.ts's consumePendingInvites().
CREATE TABLE workspace_invites (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 email text NOT NULL,
 role text NOT NULL CHECK (role IN ('admin','pm','contributor')),
 invited_by uuid NOT NULL REFERENCES app_users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (workspace_id, email)
);
CREATE INDEX workspace_invites_email ON workspace_invites(email);
