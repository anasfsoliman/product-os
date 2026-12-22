# Setup guide

Deployment-specific inputs only — nothing here is invented or guessed; every
value below is something an operator supplies. Copy `.env.example` to
`.env.local` (or your platform's secret store) and fill in the values this
guide describes.

## 1. Database

- `DATABASE_URL` — a dedicated PostgreSQL database per environment. Do not
  share one database between environments; migrations are versioned and
  applied in order (`npm run db:migrate`), and running a newer migration set
  against a shared database makes rollback harder than it needs to be.
- `TOKEN_ENCRYPTION_KEY` — 32 random bytes, base64-encoded (`openssl rand
  -base64 32`). Used to encrypt stored OAuth tokens and a few other
  sensitive payloads at rest. Rotating it invalidates every stored
  connection token (users reconnect).

Run migrations in order: `npm run db:migrate`. Migrations are additive —
`001` through `010` as of this writing — and the migration runner
(`scripts/migrate.mjs`) refuses to re-apply a changed migration file, so
never hand-edit an already-applied migration.

## 2. Core app config

- `PRODUCT_OS_MODE=private` — required for the authenticated app and every
  private API route to function at all (`demo` mode is for the public demo
  only and never touches the database).
- `APP_ORIGIN` — the deployment's own origin (e.g. `https://products.example.com`).
  Must be `https:` outside local development.
- `ALLOWED_EMAILS` — comma-separated exact allowlist of who can sign in.
  There is no self-serve signup; every account is explicitly allowlisted.
- `AUTH_APPROVED=true` — a second, explicit gate on top of the Google OAuth
  credentials below (sign-in is refused if this isn't `"true"`, even with
  valid credentials configured).
- `GOOGLE_AUTH_CLIENT_ID` / `GOOGLE_AUTH_CLIENT_SECRET` — a Google Cloud
  OAuth 2.0 Web application client. Authorized redirect URI:
  `<APP_ORIGIN>/api/auth/callback`.

## 3. Workspace bootstrap (first login)

1. Sign in with the first allowlisted account. `server/auth.ts` creates a
   workspace for that user automatically on first login and makes them its
   admin (`server/workspace-auth.ts`'s `ensureOwnWorkspace`).
2. Call `GET /api/os/workspace` (while signed in) to get that workspace's
   `workspaceId`.
3. Set `PUBLIC_WORKSPACE_ID` to that value. This is the one workspace
   exposed on the public pages (`/backlog`, `/roadmap`, `/projects`,
   `/alignments-public`, `/request`) — Prepit's real deployment is one
   shared workspace, not a multi-tenant product, so this is a single
   deployment-wide setting rather than something derived per-request.
4. Invite additional PMs/contributors from `/members` (admin-only). An
   invite is keyed by email and consumed automatically the next time that
   person signs in — they still need to be on `ALLOWED_EMAILS` to sign in
   at all; the invite alone doesn't grant login access, only workspace
   membership once they do sign in. A workspace is never left with zero
   admins — demoting or removing the last admin is refused.

## 4. AI (Anthropic)

- `ANTHROPIC_API_KEY` — server-side only, never exposed to the browser or
  echoed into a prompt/log.
- `ANTHROPIC_MODEL` — a specific model id (e.g. `claude-sonnet-5`). Verify
  the current recommended model id against Anthropic's own documentation
  before deploying; this is intentionally not hardcoded or defaulted in
  code.
- `AI_DATA_PROCESSING_APPROVED=true` — a separate, explicit gate; AI
  features (suggestion generation, feature-check, PM chat) refuse to run
  without it, independent of whether an API key is configured.

## 5. GitHub Projects connector

1. Register a **GitHub App** (not an OAuth App) at the organization level:
   - Organization permission: **Projects: Read-only**
   - Repository permissions: **Issues: Read and write**, **Metadata: Read-only**
   - Enable "Expire user authorization tokens" so refresh tokens work.
   - Callback URL: `<APP_ORIGIN>/api/os/oauth/github`
2. Install the App on the organization — prefer **All repositories**: board
   items can reference repos with no API to list them up front, so
   "selected repositories" means a manual re-grant every time a new repo
   shows up on the board (the connector will surface a setup banner for a
   repo it can't yet access rather than failing silently).
3. Set `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` from the App's
   credentials, `APPROVED_CONNECTORS` must include `github`.
4. Set `GITHUB_ORG` (e.g. `prepits`) and `GITHUB_PROJECT_NUMBERS`
   (comma-separated board numbers, e.g. `7,17` for Engineering/Design).
5. Have one PM connect GitHub (Settings → Integrations in the app). All
   reads use this one stored connection regardless of who's viewing —
   document which person this is, since the connector breaks for everyone
   if their authorization is later revoked.
6. After the first fetch, configure the status mapping for each board
   (`POST /api/os/github/mapping`) — the real status options are discovered
   live from GitHub, never hardcoded, so this step can't happen until after
   step 5's first fetch.

## 6. ClickUp (transitional import)

- `CLICKUP_CLIENT_ID` / `CLICKUP_CLIENT_SECRET` — a ClickUp OAuth app.
  `APPROVED_CONNECTORS` must include `clickup`.
- After connecting, a PM uses the discovery endpoints
  (`GET /api/os/clickup/discover/...`) to pick a space/list, maps its
  statuses and relevant custom fields, and saves a draft import config
  (`POST /api/os/clickup/import-configs`). Nothing is imported until a PM
  explicitly approves it (`POST /api/os/clickup/import-configs/approve`) —
  this is a one-time action per list, not a recurring setup step.

## 7. Gmail and Read AI (per-user, optional)

- `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET`, `GMAIL_COMPLIANCE_APPROVED=true`
  — a Google OAuth client with the `gmail.readonly` scope only (restricted
  scope, requires Google's own verification/compliance review for
  production use — budget time for that separately from this setup).
- `READAI_CLIENT_ID` / `READAI_CLIENT_SECRET` / `READAI_AUTHORIZATION_URL`
  — Read AI's OAuth app; the authorization URL must be an
  `https://authn.read.ai/...` URL (checked at connect time, not just
  trusted from config).
- `APPROVED_CONNECTORS` must list every provider enabled above
  (`notion,clickup,readai,gmail,github` — whichever subset applies).
  Each user connects their own account from Settings → Integrations; there
  is no shared/service-account mode for these two.

## 8. Scheduled fetch (cron)

- `CRON_SECRET` — any long random string. Vercel Cron sends it back as
  `Authorization: Bearer <value>`; `app/api/cron/fetch-all` refuses to run
  without a match (503 if unset, 401 if mismatched — verified, never
  silently open).
- `vercel.json` already schedules `/api/cron/fetch-all` at `0 7 * * *`
  (intended as 09:00 Africa/Cairo). **Re-verify this UTC offset at deploy
  time** — Egypt's DST policy has changed more than once in recent years;
  `0 7 * * *` assumes standard time (UTC+2) with no DST currently in effect.
  A manual "Fetch all sources" button (Approvals page) exists independent
  of the schedule for testing or an off-schedule run.

## 9. Notion (optional, legacy)

Only needed if you still want the existing Notion task-sync path available
alongside native task storage (which never requires it):
`NOTION_CLIENT_ID` / `NOTION_CLIENT_SECRET`, `APPROVED_CONNECTORS` including
`notion`.

## 10. Verifying the deployment

```bash
npm install
npm run typecheck
npm test
npm run build
npm run db:migrate   # against the real DATABASE_URL
npm run start
```

Then, signed in as the first allowlisted PM: confirm `/`, `/alignments`,
`/chat`, `/approvals` load; confirm `/backlog`, `/roadmap`, `/projects`,
`/request` show real data once `PUBLIC_WORKSPACE_ID` is set (an honest
"not configured" message beforehand, never a crash); trigger "Fetch all
sources" once each connector is set up and confirm per-provider results.
