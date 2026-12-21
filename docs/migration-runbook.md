# Migration runbook

How this upgrade changes the database, what happens to existing private
data, and how to apply/roll back each migration. Read this before applying
`002` through `007` against a deployment that already has real users.

## Principles this upgrade follows

- **Additive only.** `001_private_workspace.sql` is never edited. Every
  later migration only adds tables/columns, or narrowly `ALTER`s a
  constraint (documented per-migration below) — nothing in `001` is
  dropped or renamed.
- **Nothing is auto-published.** Migration `002` backfills a `workspaces` +
  `workspace_members` row for every *existing* user so today's single-
  tenant behavior is unchanged until someone is explicitly invited
  elsewhere — it does **not** touch anyone's `workspace_state` JSON blob,
  and it does not create any `backlog_requests`/`roadmap_features`/
  `projects` rows from that content. Publishing a feature from the private
  blob into the shared schema is a separate, explicit, PM-triggered action
  (`POST /api/os/publish-feature`) — rollback for publishing is simply "don't
  call it"; nothing auto-runs on a schedule or on migration.
- **New users after migration time.** The one-time backfill in `002` only
  covers users that existed when it ran. `server/auth.ts`'s `loginFinish()`
  calls `ensureOwnWorkspace()` on every login (a no-op after the first time
  for a given user), so anyone signing up after the migration gets the same
  bootstrap automatically — this was a real gap caught and fixed during
  implementation (see `tests/public-intake-schema.test.ts`'s and
  `tests/chat.test.ts`'s "new users after migration time" coverage).

## Migration-by-migration

| File | What it does | Destructive? |
|---|---|---|
| `001_private_workspace.sql` | Pre-existing. Per-user workspace blob, connections, suggestions, write_proposals, audit, rate limits. | — (baseline) |
| `002_shared_workspace.sql` | Drops the obsolete `no_accepted_tasks` CHECK (native task storage no longer requires Notion). Adds `workspaces`/`workspace_members` (backfilled for existing users), the relational `backlog_requests`/`roadmap_features`/`projects`/`project_tasks`, private `source_records`, the generalized `proposals` table, `fetch_runs`. Adds `github` to the `connections.provider` CHECK. | No drops of existing data. The `no_accepted_tasks` CHECK removal only *permits* previously-blocked writes — it doesn't change any stored row. |
| `003_public_intake.sql` | Adds `app_users.display_name` (nullable — no name shown publicly until set), the `Uncategorized` category value, `backlog_requests.supporting_links`, `public_rate_limits`, `intake_routing_rules`, `intake_default_pm`. | No |
| `004_github_connector.sql` | Adds `github_projects`, `github_discovered_repositories`. | No |
| `005_clickup_import.sql` | Adds `clickup_import_configs`, `clickup_task_links`, `clickup_sync_state`. Does not touch the existing ClickUp suggestion-read path or its settings. | No |
| `006_alignments.sql` | Adds `meeting_types`, `alignment_teams`, `meetings`, `alignment_items`, `alignment_suggestions`, `alignment_snapshots`. Wholly new tables — no prior alignment concept existed. | No |
| `007_pm_chat.sql` | Adds `pm_chat_conversations`, `pm_chat_messages` (private per-user). | No |
| `008_workspace_invites.sql` | Adds `workspace_invites` (email-keyed, consumed on next login). | No |
| `009_record_lifecycle.sql` | Adds `archived_at`/`deleted_at`/`merged_into_id` to `backlog_requests`/`roadmap_features`/`projects`/`project_tasks` (`project_tasks` gets `archived_at`/`deleted_at` only — it isn't independently mergeable). All three are soft markers only; no row is ever actually deleted by this system. | No |
| `010_saved_views.sql` | Adds `saved_views` (PM-specific saved filter/search query strings for the backlog/projects/roadmap pages, unique per user+page+name). | No |

Apply with `npm run db:migrate` (`scripts/migrate.mjs`) — it tracks applied
migrations in `schema_migrations`, runs each file in its own transaction,
and refuses to continue if an already-applied migration's checksum no
longer matches its stored checksum (protects against someone hand-editing
a migration file after it's already run somewhere).

## Rollback

There is no down-migration tooling (consistent with the pre-existing
convention — `001` never had one either). Each migration above is purely
additive (new tables, or a narrow constraint change), so the practical
rollback for a bad deploy is: stop using the new code paths (revert the
application deployment), leave the new empty tables in place (harmless),
and only consider a manual `DROP TABLE`/constraint revert if you are certain
no row has been written to the new tables yet. Once real data exists in
e.g. `backlog_requests` or `proposals`, treat that as real data — reverting
schema at that point needs a deliberate, reviewed plan, not a blind rollback
script.

## Legacy private data handling

- Existing `workspace_state` JSON blobs (PRD builder content, stories, QA,
  decisions, documents) are **never migrated automatically** into the new
  shared tables. `lib/domain.ts`'s existing shape is untouched — the new
  `roadmap_features` table is a thin shadow (`domain_feature_owner_id` +
  `domain_feature_id`) pointing back at that content, created only when a
  PM calls `publish-feature`.
- Existing Notion-connected task suggestions (`suggestions` table) and
  Notion write proposals (`write_proposals`) are untouched and keep working
  exactly as before — native task storage is additive, not a replacement
  that requires migrating away from Notion.
- The synthetic public demo (`/demo`, `lib/demo.ts`) makes zero API/database
  calls by construction (`assertProductionAccess()`); it was not changed by
  this upgrade and remains architecturally separate from the new live
  public views (`/backlog`, `/roadmap`, `/projects`, `/alignments-public`),
  which do read real shared-workspace data.

## Before running against a production database

1. `pg_dump` a backup. Not because these migrations are expected to be
   destructive — because any schema change against a database holding real
   user data deserves a verified backup regardless.
2. Run `npm run db:migrate` against a copy of production data first
   (locally or in a staging environment), then run the full `npm test`
   suite and manually sign in and click through `/`, `/alignments`,
   `/approvals`, `/chat` before touching the real database.
3. Only after that, run `npm run db:migrate` against production, during a
   low-traffic window (it holds a Postgres advisory lock for the duration,
   so concurrent app instances attempting the same migration serialize
   safely rather than racing).
