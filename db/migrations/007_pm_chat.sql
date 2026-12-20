-- PM-only Claude chat (PRD §14). Private per-user: conversations and their
-- messages are visible only to the PM who had them, same as any other private
-- source — never shared, never used to infer consent for anything public.

CREATE TABLE pm_chat_conversations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 title text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pm_chat_conversations_user ON pm_chat_conversations(user_id, updated_at DESC);

CREATE TABLE pm_chat_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 conversation_id uuid NOT NULL REFERENCES pm_chat_conversations(id) ON DELETE CASCADE,
 role text NOT NULL CHECK (role IN ('user','assistant')),
 content text NOT NULL,
 -- Proposal ids this message resulted in (if the model asked to change a
 -- record) — never an applied change; the question alone never authorizes a
 -- write, chat only ever queues the same approval-gated proposal a background
 -- job would.
 proposal_ids uuid[] NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pm_chat_messages_conversation ON pm_chat_messages(conversation_id, created_at);
