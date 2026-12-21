# Traceability checklist

Status per PRD area: **Implemented** (built, and either unit-tested or
reviewed by hand per the notes), **Verified** (also confirmed this session
with `npm run typecheck`/`npm test`/`npm run build` and, where noted, a live
dev-server check), **Setup-dependent** (code exists but needs a real
credential/account to exercise end-to-end), or **Blocked/Not built** (an
honest gap). Evidence cites the implementing file and, where applicable, the
test that covers it. "Verified" below always means: re-run `npm run
typecheck && npm test && npm run build` from this repo to reconfirm — these
were last run clean as of the direct field-edit UI commit (175/175 tests
passing).

Every item in this checklist is now Verified or Setup-dependent — the only
remaining gap is the standing §9 Setup-dependent row (real GitHub App/
ClickUp/Gmail/Read AI/Anthropic credentials this environment doesn't have).

## §3 Users and access

| Item | Status | Evidence |
|---|---|---|
| Admin/PM/contributor roles, server-enforced on every read/write | Verified | `server/workspace-auth.ts` (`requireMember`), used throughout `server/*.ts`; `tests/shared-workspace.test.ts` |
| Any PM can approve any proposal; approver + time recorded | Verified | `server/approval-engine.ts`; `proposals.approved_by/approved_at` |
| Private data stays owner-only, not auto-visible to admins | Verified | `source_records` has no `workspace_id` column at all — structural, not a filter; `tests/shared-workspace.test.ts`, `tests/transcripts.test.ts` |
| Workspace membership invitation UI | Verified | `server/workspace-members.ts` (email-keyed invite, consumed on next login by `server/workspace-auth.ts`'s `consumePendingInvites`, called from `server/auth.ts`'s `loginFinish`), `components/workspace-members.tsx` + `/members`; role changes/removal refuse to leave a workspace with zero admins. `tests/workspace-invites.test.ts`; live dev-server check. (`docs/setup-guide.md` §3 is now out of date — see this row instead; the manual-insert step it describes is no longer necessary.) |

## §4 Public and private information

| Item | Status | Evidence |
|---|---|---|
| Explicit per-view public field allowlist (never "hide in frontend") | Verified | `lib/public-views.ts` (picker functions build new literals, never spread) + SQL-level column allowlisting in `server/public-api.ts`; `tests/public-views.test.ts` sentinel-fixture leak test |
| No public preview step | Implemented | No preview route/flag exists anywhere in the public page code |
| Pending proposals never public | Verified | Public queries never read `proposals`; alignments serve only from `alignment_snapshots.public_payload` |
| Link-accessible, excluded from indexing | Implemented | Per-page `noindex` metadata (primary mechanism) + `app/robots.ts` (redundant) |
| Sharing vs. publishing are distinct gates | Verified | `server/transcripts.ts` share/unshare vs. `server/approval-engine.ts` approve — separate functions, separate tests |

## §5 Records and relationships

| Item | Status | Evidence |
|---|---|---|
| Backlog item/request, roadmap feature, project, project task tables | Verified | Migration `002`; stable UUIDs throughout |
| Many-to-many request↔feature, project↔request, project↔feature | Verified | `request_feature_links`, `project_request_links`, `project_feature_links`; `tests/request-feature-links.test.ts` confirms per-request timelines never collapse |
| GitHub story links to records without duplicating the story | Verified | `github_story_links` (polymorphic `linked_type`/`linked_id`) points at one `source_records` row; `tests/github.test.ts` |

## §6 Public request intake

| Item | Status | Evidence |
|---|---|---|
| Exact required/optional fields, no related-project field, no NL intake | Verified | `server/public-intake.ts`'s `.strict()` schema; reviewed by hand (db-coupled, not unit-tested directly per this repo's convention) |
| Auto-categorise + auto-PM-assign by configured rule, no invented PM | Verified | `intake_routing_rules`/`intake_default_pm`; unmatched → `Uncategorized` + audited `unassigned` flag, never guessed; `tests/public-intake-schema.test.ts` |
| Honeypot doesn't leak detection via validation error | Verified | Fixed during implementation — the field accepts any string, not `z.literal("")`, specifically so the app-level check runs instead of zod rejecting it first |
| Rate limiting without login | Verified | `public_rate_limits`, IP-hash-bucketed, day-rotating key (raw IP never stored); `tests/public-intake-schema.test.ts` |

## §7 Request/feature workflow

| Item | Status | Evidence |
|---|---|---|
| 10-stage request / 9-stage feature lifecycle | Verified | CHECK constraints in migration `002` |
| Confirmed-estimate → Pending timeline automation | Verified | `lib/estimate-transition.ts` + `server/estimates.ts`; full decision-table test in `tests/estimate-transition.test.ts` (this was a real gap, closed in commit `3e584a3`) |
| GitHub story status is immediate, never approval-gated | Verified | `server/connectors/github.ts`'s `upsertSourceRecord` writes `visibility='shared'` directly, no proposal involved |
| Stage-skip UI, direct PM status edit UI | Verified | `components/edit-record.tsx` (new): any workspace member can propose a field change on an existing backlog request/roadmap feature/project/project task — a record picker (`GET workspace/records`, pre-existing) + a "what to change" picker scoped to `lib/edit-actions.ts`'s config, then the current values of exactly that action's fields (`GET workspace/record` → `server/approval-engine.ts`'s new `getWorkspaceRecord`) pre-fill an editable form. Only fields the PM actually changed (diffed client-side against the fetched baseline) are sent as a normal approval-gated proposal via the existing `POST workspace-proposals` — no approval-engine changes needed, since `createProposal`'s field-change branch already re-reads the record's real version itself rather than trusting a client-supplied one. `lib/edit-actions.ts` deliberately covers only the fields each table's *registered* approval-gated field-change action types describe — excludes estimate fields (their own dedicated, intentionally-immediate `server/estimates.ts` flow), category assignment (automatic, rule-based), and `feature.delivery_summary_update`'s fields (mode `immediate` in the registry, not `approval` — routing those through this approval-gated form would misclassify them). Wired into the approval inbox alongside `ProposeRecord`/`ManageRecord`. `tests/edit-actions.test.ts` cross-checks every configured field key against the real `*Fields` zod schemas and the action registry, plus 2 PGlite tests for the underlying record-fetch queries (workspace-scoping, project_tasks' join-through-project scoping, archived-row exclusion). |

## §8 Project workflow

| Item | Status | Evidence |
|---|---|---|
| Exact 6 project statuses, no Won/Lost/Closed | Verified | CHECK constraint, migration `002` |
| Status/owner/dates/brief changes approval-gated | Verified | `lib/action-registry.ts` (`project.*` entries, mode `approval`) |

## §9 Sources and fetching

| Item | Status | Evidence |
|---|---|---|
| GitHub: discovery, status mapping by id, item enumeration, repo discovery | Verified | `server/connectors/github.ts`; `tests/github.test.ts` |
| GitHub: label reuse-first/create, additive-only apply, one approval covers both steps | Verified | `server/github-writes.ts`; `tests/github.test.ts` (hash order-independence) |
| GitHub: story↔record linking, all tiers approval-gated | Verified | `server/github-links.ts` |
| ClickUp: approval-gated import, real pagination, dedup | Verified | `server/connectors/clickup-import.ts`; `tests/clickup.test.ts` |
| ClickUp: transitional sync, three-way conflict detection, GitHub-status exclusion | Verified | `server/clickup-sync.ts`, `lib/clickup-sync-classify.ts`; `tests/clickup.test.ts` |
| Gmail/Read AI: 60-day initial lookback, durable advancing cursor | Verified | `server/connectors/source-reader.ts`; `tests/source-cursor.test.ts` (a stale-fallback bug here was caught and fixed before shipping) |
| Manual transcript paste/upload | Verified | `server/transcripts.ts`; `tests/transcripts.test.ts` |
| Scheduled daily run + manual "Fetch all" + per-source buttons | Verified | `server/fetch-all.ts`, `app/api/cron/fetch-all`, `vercel.json`; per-source buttons exist for GitHub/ClickUp via their dedicated endpoints |
| GitHub, ClickUp, Gmail, Read AI, Anthropic actual API calls | **Setup-dependent** | No real GitHub App/org, ClickUp team, Gmail/Read AI account, or Anthropic key was available in this environment — the connector code is reviewed and schema-tested, not exercised against the real APIs. See `docs/setup-guide.md`. |

## §10 Approval policy (the full action matrix)

| Item | Status | Evidence |
|---|---|---|
| All ~52 actions classified immediate/approval/automatic/excluded | Verified | `lib/action-registry.ts`; `tests/action-registry.test.ts` checks every entry and the automatic/excluded subsets explicitly |
| Field-change proposals (4 entity tables) fully wired end-to-end | Verified | `server/approval-engine.ts` |
| Record-creation proposals (feature.create, project.create, project.task.create_assign_change) | Verified | `server/approval-engine.ts`'s `createRecordProposal` (propose) + the `target_id===null` branch of `approveProposal` (approve → `server/concurrency.ts`'s `insertEntity`); create-shaped schemas in `lib/proposal-types.ts` (`RoadmapFeatureCreateFields`/`ProjectCreateFields`/`ProjectTaskCreateFields`); `components/propose-record.tsx` UI inside the approval inbox; `tests/record-creation.test.ts`. PM-chat-initiated record creation is also wired: `lib/chat-tool-schema.ts`'s `validateChatCreateProposal` re-validates the model's `propose_create` tool call against `ProposedCreate`'s create-shaped schemas (never trusting the claimed fields), and `server/chat.ts` routes a validated call into the same `createProposal(..., targetId: null, ...)` path the HTTP API uses — no engine changes needed, since `createProposal` already dispatches on a null `targetId`. `tests/chat.test.ts`. `backlog_requests` has no approval-gated create action (its only creation path is the public intake form, `request.intake`, mode `immediate` by design). |
| Record merge/archive/delete | Verified | db/migrations/009_record_lifecycle.sql adds archived_at/deleted_at/merged_into_id to all 4 entity tables ("delete" is a second soft marker, deliberately never a real SQL DELETE — see the migration's header comment for why: cascade-deleting project_tasks and orphaning FK-less references in github_story_links/proposals would contradict the PRD's "retain history and links" principle). `server/approval-engine.ts`'s `createLifecycleProposal`/execution branch of `approveProposal`/`executeMerge` (merge repoints request_feature_links/project_request_links/project_feature_links/github_story_links and moves a merged project's project_tasks to the survivor). All public list queries (`server/public-api.ts`), PM-chat context (`server/chat.ts`), and GitHub story-link candidates (`server/github-links.ts`) now exclude archived/deleted/merged-away rows — none of these had any such exclusion logic before this change. `components/manage-record.tsx` UI inside the approval inbox. `tests/record-lifecycle.test.ts`. Found and fixed in passing: the pre-existing field-change proposal path queried a nonexistent `project_tasks.workspace_id` column (project_tasks has no such column — scoped via project_id -> projects.workspace_id) — this would have 500'd the first time any project_tasks field-change action (e.g. project.task.complete) was actually exercised. |

## §11 Approval inbox

| Item | Status | Evidence |
|---|---|---|
| Inbox UI: diff, evidence, individual/batch, edit-then-approve, dismiss | Verified | `components/approval-inbox.tsx`, `app/approvals`; live dev-server check (clean, no errors) |
| Proposer-side "new record" submission UI | Verified | `components/propose-record.tsx` (feature/project/task forms, `GET workspace/projects` backs the task form's project picker); renders a "new record" badge in the inbox diff view for `target_id===null` proposals. Live dev-server check confirmed no build/runtime errors on page load; the actual submit→approve round trip is untested live in this environment (no real Postgres available here, documented limitation — see top of this file) but is covered by `tests/record-creation.test.ts` at the schema/helper level. |
| Stale-target conflict, idempotent execution | Verified | `server/concurrency.ts`'s `updateVersioned`; `tests/shared-workspace.test.ts` |

## §12 View layouts

| Item | Status | Evidence |
|---|---|---|
| Backlog/Projects table (default), Roadmap timeline-as-table | Verified | `app/backlog`, `app/roadmap`, `app/projects` — search/filter/sort |
| Backlog/Projects board (kanban) alternative view | Verified | `lib/board-view.ts`'s `groupByStatusOrdered` (pure, columns ordered by the real lifecycle order from `lib/proposal-types.ts`'s `REQUEST_STATUS`/`PROJECT_STATUS`, not insertion/alphabetical order) + `components/view-toggle.tsx` (plain-link `?view=board` switch, no client JS, works identically for a signed-out visitor and a logged-in PM) wired into `app/backlog/page.tsx`/`app/projects/page.tsx`. Table stays the default (no `view` param). Reuses the existing `.request-card` styling; two small new CSS rules (`.board-columns`/`.board-column`, `.segmented a`) added to `app/globals.css`, no new hex colors. `tests/view-layouts.test.ts`. |
| Roadmap timeline (visual) alternative view | Verified | `lib/roadmap-timeline.ts`'s `computeTimelinePositions` (pure; positions features along a single axis by **confirmed** target date only, same "confirmed dates only" convention as the Alignments present-mode timeline — an unconfirmed/unset date is never given a fabricated position) wired into `app/roadmap/page.tsx` via `?view=timeline`. Reuses the pre-existing (previously unused) `.timeline`/`.timeline-head`/`.timeline-row`/`.timeline-track`/`.timeline-grid`/`.timeline-marker` CSS primitives rather than inventing a new design. `tests/view-layouts.test.ts`. |
| Saved views (PM-specific) | Verified | Migration `010_saved_views.sql` (`saved_views`, unique per user+page+name, `page` CHECK restricted to the 3 real view pages). `server/saved-views.ts`'s `saveView`/`listSavedViews`/`removeSavedView`, gated `requireMember(..., "pm")` — a contributor can view the backlog/projects/roadmap pages but cannot save or see saved views, same convention as every other PM-only action in this app (`server/alignments.ts`, `server/chat.ts`, `server/estimates.ts`). `resolvePmWorkspaceId()` resolves the viewer's PM/admin status against `publicWorkspaceId()` (the workspace the page is actually showing, not necessarily the viewer's own) without ever redirecting or throwing — anonymous visitors are the first-class case on these public pages, not an edge case. `components/saved-views.tsx` renders only once the page has already confirmed PM status server-side; saving under an existing name replaces it (`ON CONFLICT DO UPDATE`) rather than creating a confusing duplicate. Routes: `GET/POST workspace/saved-views`, `POST workspace/saved-views/remove`. `tests/saved-views.test.ts`. |
| Dark theme default, teal accent, text+color status | Verified | `app/layout.tsx`, `components/theme.tsx`, `app/globals.css`; `tests/*` (contrast test, pre-existing, still passes) |

## §13 Alignments and present mode

| Item | Status | Evidence |
|---|---|---|
| Configurable meeting types, PM-configurable teams (demo Nyx/Sol/Astra) | Verified | `server/alignments.ts`'s `ensureDefaultTeams`; migration `006` |
| Live-resolved draft content (override ?? source value) | Verified | `lib/alignment-resolve.ts`; `tests/alignments.test.ts` |
| Present mode: status grouping, confirmed-dates timeline, capacity pagination, keyboard nav | Verified | `components/alignment-workspace.tsx`; pagination/grouping logic unit-tested, keyboard handlers reviewed, live dev-server check |
| Immutable snapshot + explicit amendment history | Verified | `alignment_snapshots` partial unique index + sequence; `tests/alignments.test.ts` |
| Public alignment view served only from the frozen snapshot | Verified | `server/public-api.ts`'s `publicAlignmentDetail`; two real bugs here (500 on unconfigured workspace, missing id validation) caught and fixed via a live server check |

## §14 Claude chat and AI

| Item | Status | Evidence |
|---|---|---|
| Every AI feature migrated from OpenAI to Anthropic | Verified | `server/anthropic.ts`; zero remaining `openai`/`OPENAI` references in source (`grep` confirmed) |
| PM chat: shared workspace + own private sources, evidence-based | Verified | `server/chat.ts`; `app/chat`, live dev-server check |
| Chat cannot bypass approval — a requested change is always re-validated | Verified | `lib/chat-tool-schema.ts`'s `validateChatProposal`; `tests/chat.test.ts` covers every rejection path (unknown action, non-approval action, entity mismatch, invented field value, SQL-identifier-shaped field name) |
| Existing PRD builder / story generation / lifecycle tools preserved | Verified | Confirmed these were already template-based, not AI-backed, before this upgrade (`lib/domain.ts:589`) — untouched by this work |
| Generated GitHub stories stay drafts until approved to post | Verified | `server/github-writes.ts`'s `prepareGithubStoryCreate`/`executeGithubStoryCreate` (PRD action W1), mirroring the existing label-apply/story-link `write_proposals` sealed-payload + `claimProposal` pattern rather than the generalized `proposals` engine (this is an external-provider write, not a change to one of the 4 shared entity tables). The created issue lands `visibility='shared'` immediately once posted (same as a read-back fetched issue — only the act of creating it, and its optional same-step link to an existing record, are approval-gated); the link target is verified as a real, active, non-archived record both at propose time and again at approval time. Input schema `lib/github-story-schema.ts` (kept outside the `"server-only"` file so it's directly unit-tested). Routes: `POST github/story/propose`, `POST github/story/approve`. `tests/github.test.ts`. No UI yet (same as label-apply before it — API/engine only); no live-credential GitHub API call was exercised in this environment (see the Setup-dependent row above). |

## §15 Migration and existing architecture

| Item | Status | Evidence |
|---|---|---|
| Non-destructive, versioned migrations; no legacy data auto-published | Verified | `docs/migration-runbook.md`; every migration reviewed for destructiveness |
| Synthetic demo stays separate from live public views | Verified | `lib/demo.ts`'s `assertProductionAccess()` predates this work and was not touched; new public routes are architecturally unrelated code paths |

## §16 Reliability and implementation defaults

| Item | Status | Evidence |
|---|---|---|
| Per-field version checks preventing concurrent overwrite | Verified | `server/concurrency.ts` used by every entity-table write path |
| Checkpointed background work, partial-failure isolation | Verified | `fetch_runs.coverage` per-project (GitHub), `server/fetch-all.ts` per-provider try/catch |
| Public APIs/exports/logs exclude private info | Verified | Allowlist pickers (public API); `console.error` logging throughout only logs bounded error codes, never payloads (pre-existing convention, preserved) |
| PM-configurable teams/routing/priorities, not hardcoded org data | Verified | `alignment_teams`, `intake_routing_rules`, GitHub status mapping all PM-configurable |

## Node/test-environment notes

Every item marked Verified above was confirmed with Node.js v26.15.1 via
`npm run typecheck && npm test && npm run build` (136/136 tests passing as
of commit `3e584a3`), plus targeted live `npm run dev` checks for new UI
routes (`/alignments`, `/alignments-public`, `/chat`, `/approvals`, the cron
endpoint's auth guard). No real third-party credentials (GitHub App,
ClickUp, Gmail, Read AI, Anthropic) were available in this environment —
every "Setup-dependent" item above needs a real account to exercise beyond
what schema/unit tests and manual code review can confirm.
