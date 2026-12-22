# Agent instructions

Shared maintenance instructions for any AI coding agent working in this
repository (Claude Code, Codex, or otherwise). `CLAUDE.md` in this same
directory is a one-line pointer back here — keep instructions in this one
file, not duplicated or forked across the two.

## Before changing anything

- Read `docs/traceability-checklist.md` first — it says what's actually
  implemented and verified versus a known, intentional gap. Don't re-build
  something already there, and don't assume a "Not built" row is an
  oversight without checking why (several are deliberate phase-1 scope
  boundaries, documented inline in the relevant code).
- Read `docs/setup-guide.md` and `docs/migration-runbook.md` before touching
  `.env.example`, any `db/migrations/*.sql` file, or deployment config
  (`vercel.json`).

## Database migrations

- Migrations are additive and numbered sequentially
  (`db/migrations/NNN_description.sql`). **Never edit an already-committed
  migration file** — `scripts/migrate.mjs` checksums every applied migration
  and refuses to continue if one has changed. Add a new migration instead,
  even for a one-line fix.
- Apply with `npm run db:migrate`. Every migration must be safe to run
  against a database that already has real rows in it — no `DROP TABLE`
  on anything that might hold data, no silently-destructive `ALTER`.

## Testing conventions (this matters for where new code goes)

This repo splits logic into two categories, and tests follow that split:

1. **Pure logic** — no `"server-only"` import, no direct `db()`/`cookies()`
   call. Lives in `lib/*.ts` (or a plain `server/*.ts` file like
   `server/persistence.ts`/`server/concurrency.ts` that takes an injected
   `Query` callback instead of calling `db()` itself). These are directly
   unit-tested with Node's built-in test runner (`tests/*.test.ts`,
   `node --experimental-strip-types --test`).
2. **Orchestration** — tagged `"server-only"`, calls `db()`/`cookies()`
   directly. Lives in `server/*.ts`. These are **not** unit-tested directly
   in this repo (consistent with the pre-existing pattern for
   `server/notion-writes.ts`, `server/connectors/oauth.ts`, etc.) — they're
   reviewed by hand and exercised via the schema-level migration tests that
   construct the same tables/constraints via `@electric-sql/pglite`.

**A real, repeated gotcha**: a file tagged `"server-only"` cannot be
imported directly by a test — the `server-only` npm package unconditionally
throws unless the importer is inside a bundler's `react-server` export
condition, which `node --test` never is. If you need to unit-test logic
that currently lives in a `"server-only"` file, extract the pure part into
a sibling `lib/*.ts` file (see `lib/anthropic-parsing.ts`,
`lib/github-label-hash.ts`, `lib/transcript-limits.ts`,
`lib/chat-tool-schema.ts` for the pattern) rather than removing the tag from
a file that genuinely holds secrets or does real I/O.

**Another real, repeated gotcha**: when a migration test inserts
`app_users` rows, insert them **between** `001_private_workspace.sql` and
`002_shared_workspace.sql`, not after all migrations — `002`'s workspace
backfill only covers users that exist when it runs. Inserting a user after
`002` has already run simulates a brand-new post-migration signup, which
needs `server/workspace-auth.ts`'s `ensureOwnWorkspace()` (called from
`server/auth.ts`'s `loginFinish()`) instead of the backfill — see
`tests/chat.test.ts` or `tests/public-intake-schema.test.ts` for both
patterns side by side.

Run before considering any change done:

```bash
npm run typecheck
npm test
npm run build
```

## AI/Anthropic conventions

- Every AI call goes through `server/anthropic.ts` (`anthropicStructured`
  for forced structured output via tool use, `callAnthropic` for a
  freer-form call like chat). Never hand-roll a raw `fetch` to
  `api.anthropic.com` elsewhere.
- Model id comes from `ANTHROPIC_MODEL` (env), never hardcoded.
- **Any model output that could become a proposal or a database write must
  be re-validated server-side against the real schema/action registry
  before it's trusted** — see `lib/chat-tool-schema.ts`'s
  `validateChatProposal` for the pattern (never assume a forced-tool-use
  call means the model's claimed action type or field shape is actually
  valid).

## Approval engine conventions

- A new approval-gated action starts with one entry in
  `lib/action-registry.ts` (`ACTION_REGISTRY`) — this is the single source
  of truth for immediate/approval/automatic/excluded classification; don't
  add an ad hoc gating check elsewhere that could drift from it.
- Field-change proposals go through `server/approval-engine.ts`
  (`createProposal`/`approveProposal`), validated against
  `lib/proposal-types.ts`'s per-entity-table Zod schemas — a new mutable
  field on `backlog_requests`/`roadmap_features`/`projects`/`project_tasks`
  needs an entry in the matching schema there, and (if it's a real SQL
  identifier used elsewhere, e.g. ClickUp's `field_mapping`) in whatever
  column allowlist gates that path.
- External-system writes (GitHub labels, ClickUp fields) follow the
  propose → claim → advisory-lock → snapshot-revalidate → apply → record
  pattern already established in `server/notion-writes.ts` — see
  `server/github-writes.ts` for the clearest recent example, including the
  additive-not-replace-all and idempotency-pre-check conventions for
  anything that touches a mutable external collection (like GitHub labels).

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
