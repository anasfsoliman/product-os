# Product OS

**Prepit's shared product-operations workspace — backlog, roadmap, projects and alignments in one place, replacing ClickUp as the day-to-day working tool.**

Product OS brings the entire product development lifecycle into one shared workspace, from initial discovery and requirements gathering to development, release, and go-to-market. GitHub remains the working tool for Design and Engineering; Product OS reads their activity directly rather than asking them to duplicate status elsewhere.

It combines structured product management workflows with AI assistance and integrations to reduce administrative overhead, maintain context, and improve visibility across features — with every AI-proposed change to a shared record routed through a server-enforced approval queue, never applied silently.

See `docs/setup-guide.md` for deployment setup, `docs/migration-runbook.md` for upgrading an existing deployment, and `docs/traceability-checklist.md` for exactly what in the confirmed PRD is implemented, verified, setup-dependent, or still open. `AGENTS.md` has shared maintenance instructions for Claude Code and Codex.

## Key Features

### Shared Workspace, Public Views and the Approval Queue

A shared workspace with admin/PM/contributor roles sits alongside everyone's existing private workspace — backlog requests, roadmap features, projects and project tasks are durable, relational, multi-tenant-ready records (not a per-user JSON blob), with explicit many-to-many links (a request can serve several features; a feature can serve several clients, and each client's own delivery timeline is never collapsed into the others').

Public, no-login views (`/backlog`, `/roadmap`, `/projects`, `/alignments-public`) show an explicit, server-side field allowlist per view — private fields are never sent to the browser in the first place, not just hidden in the UI. A public request-intake form (`/request`) auto-categorises and auto-assigns a PM via configured rules, never a guess.

Every AI-proposed change to a shared record — a status change, a GitHub label, a story link, a ClickUp field — goes through one approval inbox (`/approvals`): current vs. proposed value, evidence, public-field impact, individual or batch approval, edit-then-approve, and dismiss. Approval re-validates the target's current version before applying; a stale target is surfaced for refreshed review, never silently overwritten. Direct PM edits remain intentional user actions that don't require a second approval.

### Product Portfolio

A centralized overview of active and recently released features, including:

- Lifecycle progress and delivery status
- Latest updates and upcoming milestones
- Outstanding actions and blockers
- Release timelines and delivery risks

### AI-Powered PRD Builder

Create product requirements documents through an interactive, interview-style AI assistant.

The assistant helps clarify requirements, identify edge cases, challenge assumptions, and produce structured PRDs.

### Feature Lifecycle Management

Manage features through customizable lifecycle checklists covering discovery, requirements, stakeholder alignment, design, engineering, QA, UAT, documentation, and release.

Steps can be completed in any order or excluded when irrelevant.

### Story & Documentation Generation

Turn product requirements into design and engineering stories, acceptance criteria, product documentation, and go-to-market materials.

### AI-Powered Task Management

Consolidate action items from connected work tools and identify what needs attention.

- Extract tasks, follow-ups, and commitments
- Identify blockers and approaching deadlines
- Deduplicate recommendations across sources
- Prioritize tasks with drag-and-drop
- Native task storage — Product OS owns the task record directly; a Notion connection is optional, never required

### PM Chat and Alignments

A PM-only chat (`/chat`) answers questions over the shared workspace plus the PM's own private connected sources, distinguishing source facts from inference from a proposed change — a request to change a record becomes a normal approval-queue proposal, re-validated server-side against the real schema before it's ever created; asking a question never authorises a write on its own.

Alignments (`/alignments`) prepare and present recurring team updates (e.g. a Product Team Alignment or Tech Showcase): side-by-side team columns whose content stays live-resolved against the underlying records until "Mark as presented" saves an immutable snapshot. A present mode groups updates by status and by a confirmed-dates-only Early/Mid/Late timeline, with full keyboard navigation. A past presented meeting can be explicitly amended without rewriting its original history.

### Delivery Risk Intelligence

Identify potential delays using milestones, dependencies, blockers, and outstanding work.

Risk assessments include supporting evidence and explanations rather than arbitrary AI-generated probabilities.

### Integrations

Designed to work with existing tools rather than replace them.

- **GitHub:** The source of truth for Design and Engineering story status. A GitHub App (user-to-server OAuth) discovers Projects v2 board fields/statuses and repositories directly from board items, with a PM-configurable status mapping keyed by option id (survives a PM renaming a status in GitHub's UI). Status, labels, assignees, comments and dates display immediately on fetch — no approval needed for a fact. Label creation/application and story↔record linking are approval-gated, one proposal per change.
- **ClickUp:** A one-time, approval-gated import of selected lists into the shared workspace (real pagination, not a bounded sample), followed by transitional sync — non-conflicting, non-semantic field changes (plain descriptive text) apply automatically; anything semantic (status, category, ownership) always queues for approval, and GitHub-governed story status is never overwritten from ClickUp. Still used, separately, for lightweight AI task-suggestion generation as before.
- **Gmail / Read.ai:** Each user connects their own account. A durable per-connection cursor (not a fixed bounded batch) tracks a 60-day initial lookback and advances forward on every fetch, so incremental fetching never silently truncates coverage. Fetched items land in the owner's private review queue; sharing one into PM review is an explicit, reversible action.
- **Manual transcripts:** Paste or upload a transcript (plain text/Markdown, size-capped) with an optional original link and meeting date — including content copied from a Claude chat or Project, since no direct connector to those exists.
- **Notion:** Optional, for task synchronization only — never required for native task storage, generation, or review.
- **Discord:** Communication context (planned).

Integration availability depends on the deployed configuration — see `docs/setup-guide.md`.

## Try the Demo

Product OS includes an interactive demo experience that can be explored without creating an account.

The demo uses entirely synthetic data and simulated AI interactions. It does not connect to real accounts, databases, or third-party services.

**Demo:** Add your public demo URL here.

## Technology

Product OS is built with a modern web application architecture, including:

- Next.js, React, and TypeScript
- Tailwind CSS
- PostgreSQL (raw `pg`, versioned SQL migrations — `npm run db:migrate`)
- Anthropic API (Claude) for every AI feature — structured output via forced tool use, with server-side model output re-validated against real schemas and source IDs before anything is stored or proposed
- Server-side integration services

## Security

Product OS is designed around data isolation, least-privilege integration permissions, server-side credential management, and approval-based actions. Public API responses use an explicit per-view field allowlist, built from scratch per response rather than filtered from a full record, so a new private column added later is never public by default.

The public demo is isolated from authenticated application data and uses fictional content, and is architecturally separate from the real public views (`/backlog`, `/roadmap`, `/projects`, `/alignments-public`), which read live shared-workspace data.

## Project Status

Product OS is under active development. See `docs/traceability-checklist.md` for exactly what from the confirmed PRD is implemented and verified versus setup-dependent or still open (board/kanban alternative views, saved views, and a few other "alternative view" items are the main gaps as of this writing).
