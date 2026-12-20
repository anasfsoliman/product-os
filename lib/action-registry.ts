// Single source of truth for the PRD's approval-policy matrix (PRD §10). Every
// action Claude or a background job can take is registered here with its gating
// mode, so the matrix and the code path can't drift apart. A new action type is
// one registry entry (+ a lib/proposal-types.ts payload variant where it carries
// a structured proposal) — never a new ad hoc gating check scattered in a route.
//
// - "immediate": no per-change PM approval; applied directly (still audited).
// - "approval": Claude may prepare a proposal immediately, but it only applies
//   once an authorised PM approves the exact change (server/approval-engine.ts,
//   a later phase; today's analog is server/notion-writes.ts).
// - "automatic": an approved exception that applies without a human click, but
//   is always audited (e.g. the confirmed-estimate -> Pending timeline move).
// - "excluded": out of phase 1 scope entirely (PRD §2's exclusion list).
export type ApprovalMode = "immediate" | "approval" | "automatic" | "excluded";

export type ActionRegistryEntry = {
  // The PRD's own action ID (PRD §10), kept for traceability back to the matrix.
  prdId: string;
  description: string;
  mode: ApprovalMode;
  entityTable?: "backlog_requests" | "roadmap_features" | "projects" | "project_tasks";
};

export const ACTION_REGISTRY = {
  "source.display.github": { prdId: "S3", description: "Display GitHub statuses/changes", mode: "immediate" },
  "source.display.github_facts": { prdId: "S4", description: "Display other GitHub source facts", mode: "immediate" },
  "source.fetch.scheduled": { prdId: "S2", description: "Scheduled fetching", mode: "immediate" },
  "clickup.import.initial": { prdId: "S1", description: "Initial ClickUp import", mode: "approval" },
  "clickup.sync.reflect": { prdId: "S5", description: "Reflect later ClickUp changes (non-conflicting only; never story updates)", mode: "immediate" },
  "source.read.private": { prdId: "S6", description: "Read selected emails/transcripts within owner's private scope", mode: "immediate" },
  "source.flag.issue": { prdId: "S7", description: "Flag connection/sync/staleness issues", mode: "immediate" },

  "link.github_story": { prdId: "L1", description: "Map GitHub stories to records", mode: "approval", entityTable: "roadmap_features" },
  "link.project_association": { prdId: "L2", description: "Associate requests/features with projects", mode: "approval" },
  "work.classify": { prdId: "L3", description: "Classify work as roadmap/client/enhancement/ad hoc", mode: "approval" },
  "request.category_assign": { prdId: "L3", description: "Request product-area category assignment (immediate exception)", mode: "automatic", entityTable: "backlog_requests" },
  "link.source_record": { prdId: "L4", description: "Associate email/meeting/document with a record", mode: "approval" },
  "duplicate.detect": { prdId: "L5", description: "Detect duplicates and recommend merge", mode: "immediate" },
  "record.merge": { prdId: "L6", description: "Merge records, retaining history and links", mode: "approval" },
  "link.flag_missing": { prdId: "L7", description: "Flag missing links/ownership/conflicts", mode: "immediate" },

  "intake.structure_nl": { prdId: "B1", description: "Structure natural-language public submissions", mode: "excluded" },
  "intake.ask_missing_info": { prdId: "B2", description: "Ask requester for missing information (offline; tool flags gaps, sends nothing)", mode: "excluded" },
  "request.enrich": { prdId: "B3", description: "Enrich submitted requests from accessible/shared evidence", mode: "immediate", entityTable: "backlog_requests" },
  "request.assign_pm": { prdId: "B4", description: "Assign initial reviewing PM by configured rules", mode: "automatic", entityTable: "backlog_requests" },
  "request.accept_reject_defer": { prdId: "B5", description: "No reject/defer workflow; PM accepts after alignment", mode: "excluded" },
  "request.intake": { prdId: "B6", description: "Enter intake/backlog on submission", mode: "immediate", entityTable: "backlog_requests" },
  "request.field_change": { prdId: "B7", description: "Change backlog priority/owner/status/target", mode: "approval", entityTable: "backlog_requests" },
  "request.estimate_confirmed_transition": { prdId: "B7", description: "Pending estimation -> Pending timeline once all applicable estimates are confirmed (automatic exception)", mode: "automatic", entityTable: "backlog_requests" },
  "request.notify_progress": { prdId: "B8", description: "No outgoing notifications in phase 1; progress via public backlog", mode: "excluded" },

  "feature.create": { prdId: "R1", description: "Create roadmap feature", mode: "approval", entityTable: "roadmap_features" },
  "feature.progress_calc": { prdId: "R2", description: "Calculate source-based story counts/progress for approved links", mode: "immediate", entityTable: "roadmap_features" },
  "feature.status_change": { prdId: "R3", description: "Change overall feature status", mode: "approval", entityTable: "roadmap_features" },
  "feature.estimate_confirmed_transition": { prdId: "R3", description: "Confirmed-estimate status transition (automatic exception)", mode: "automatic", entityTable: "roadmap_features" },
  "feature.delivery_summary_update": { prdId: "R4", description: "Update delivery summary/blockers/risks from already-shared evidence", mode: "immediate", entityTable: "roadmap_features" },
  "feature.field_change": { prdId: "R5", description: "Change feature priority/owner/target", mode: "approval", entityTable: "roadmap_features" },
  "feature.flag_risk": { prdId: "R6", description: "Flag overdue/inactive/delay risk with supporting evidence", mode: "immediate", entityTable: "roadmap_features" },
  "feature.mark_delivered": { prdId: "R7", description: "Mark released/delivered", mode: "approval", entityTable: "roadmap_features" },

  "project.create": { prdId: "P1", description: "Create project", mode: "approval", entityTable: "projects" },
  "project.brief_change": { prdId: "P2", description: "Change project brief/requirements/teams (extract immediately, apply after approval)", mode: "approval", entityTable: "projects" },
  "project.status_change": { prdId: "P3", description: "Change project status/owner/milestones/dates (extract immediately, apply after approval)", mode: "approval", entityTable: "projects" },
  "project.extract_notes": { prdId: "P4", description: "Extract decisions/actions/owners/deadlines into a private/draft record", mode: "immediate" },
  "project.task.create_assign_change": { prdId: "P5", description: "Create/assign/change follow-up tasks", mode: "approval", entityTable: "project_tasks" },
  "project.task.complete": { prdId: "P6", description: "Complete follow-up tasks", mode: "approval", entityTable: "project_tasks" },
  "project.commercial_record": { prdId: "P7", description: "Record estimates/commercial terms/commitments with explicit source evidence", mode: "approval", entityTable: "projects" },
  "project.flag_gap": { prdId: "P8", description: "Flag missing estimates/unanswered requirements/overdue actions/conflicts", mode: "immediate" },
  "project.terminal_outcome_change": { prdId: "P9", description: "Change terminal project outcome (agreed statuses only, including Live)", mode: "approval", entityTable: "projects" },

  "alignment.draft_summary": { prdId: "A1", description: "Generate draft alignment summary", mode: "immediate" },
  "alignment.publish": { prdId: "A2", description: "Publish/update shared alignment content", mode: "approval" },
  "alignment.showcase_draft": { prdId: "A3", description: "Generate showcase/leadership draft (approval before publication)", mode: "immediate" },
  "alignment.extract_meeting_notes": { prdId: "A4", description: "Extract meeting notes/decisions/action items (private/draft; approval before shared updates)", mode: "immediate" },
  "alignment.in_app_reminders": { prdId: "A5", description: "In-tool reminders/notifications (deferred, not phase 1)", mode: "excluded" },
  "alignment.external_summaries": { prdId: "A6", description: "External summaries/reminders", mode: "excluded" },

  "github.story.create": { prdId: "W1", description: "Create GitHub story", mode: "approval" },
  "github.story.edit_or_label": { prdId: "W2", description: "Edit GitHub fields/labels/links or create labels", mode: "approval" },
  "clickup.write": { prdId: "W3", description: "Write ClickUp records (no automatic mirroring)", mode: "approval" },
  "calendar.write": { prdId: "W4", description: "Create/change calendar events", mode: "excluded" },
  "email.internal": { prdId: "W5", description: "Send internal email", mode: "excluded" },
  "email.external": { prdId: "W6", description: "Send client/partner email/documents", mode: "excluded" },

  "record.archive": { prdId: "M1", description: "Archive shared records", mode: "approval" },
  "record.delete": { prdId: "M2", description: "Delete shared records", mode: "approval" },
} as const satisfies Record<string, ActionRegistryEntry>;

export type ActionType = keyof typeof ACTION_REGISTRY;

export function actionMode(actionType: ActionType): ApprovalMode {
  return ACTION_REGISTRY[actionType].mode;
}
