CREATE TABLE app_users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 subject text NOT NULL UNIQUE,
 email text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
 token_hash text PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
CREATE TABLE oauth_flows (
 state_hash text PRIMARY KEY,
 browser_hash text NOT NULL,
 user_id uuid REFERENCES app_users(id) ON DELETE CASCADE,
 provider text NOT NULL,
 encrypted_payload text NOT NULL,
 expires_at timestamptz NOT NULL
);
CREATE TABLE workspace_state (
 user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
 version integer NOT NULL DEFAULT 0,
 data jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT no_accepted_tasks CHECK (COALESCE((data->'todos')='[]'::jsonb,false))
);
CREATE TABLE connections (
 user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 provider text NOT NULL CHECK(provider IN ('notion','clickup','readai','gmail')),
 encrypted_tokens text,
 settings jsonb NOT NULL DEFAULT '{}',
 status text NOT NULL DEFAULT 'disconnected',
 last_sync timestamptz,
 last_error text,
 PRIMARY KEY(user_id,provider)
);
CREATE TABLE suggestions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 fingerprint text NOT NULL,
 encrypted_payload text NOT NULL,
 status text NOT NULL DEFAULT 'suggested' CHECK(status IN ('suggested','dismissed','accepted')),
 notion_page_id text,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,fingerprint)
);
CREATE TABLE write_proposals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 encrypted_payload text NOT NULL,
 payload_hash text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','executing','succeeded','conflict','uncertain','cancelled')),
 result jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '15 minutes'
);
CREATE TABLE audit_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id uuid REFERENCES app_users(id),
 action text NOT NULL,
 metadata jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE rate_limits (
 user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 operation text NOT NULL,
 bucket bigint NOT NULL,
 count integer NOT NULL,
 PRIMARY KEY(user_id,operation,bucket)
);
CREATE INDEX audit_user_date ON audit_events(user_id,created_at);
CREATE INDEX proposals_user_status ON write_proposals(user_id,status);
CREATE INDEX sessions_expiry ON sessions(expires_at);
