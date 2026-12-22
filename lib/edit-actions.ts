import type { ActionType, ActionRegistryEntry } from "./action-registry.ts";
import {
  REQUEST_STATUS,
  FEATURE_STATUS,
  PROJECT_STATUS,
  ProjectTaskFields,
} from "./proposal-types.ts";

type EntityTable = NonNullable<ActionRegistryEntry["entityTable"]>;

// Config for the "PM edits any field directly" UI (components/edit-record.tsx):
// which approval-gated field-change action types exist per entity table, and
// which fields each one covers. Deliberately NOT every *Fields key for a
// table — excludes:
//  - fields covered by their own dedicated flow: estimate* (server/estimates.ts,
//    an intentional direct/immediate PM edit, not approval-gated) and
//    category/additionalCategories (request.category_assign is "automatic",
//    assigned by configured rules, not a PM's direct edit).
//  - fields whose action is mode "immediate", not "approval"
//    (feature.delivery_summary_update's publishedSummary/publishedTeamInfo/
//    blockers/risks) — routing those through an approval-gated proposal here
//    would misclassify them against lib/action-registry.ts's own mode.
//  - action types that would just duplicate another entry's same field under
//    a different label (feature.mark_delivered and project.terminal_outcome_change
//    both just set `status`, already covered by *.status_change;
//    project.task.complete also just sets `status`, already covered by
//    project.task.create_assign_change's field list below).
export type FieldKind = "text" | "textarea" | "date" | "select" | "member" | "string-list";

export type EditField = {
  key: string;
  label: string;
  kind: FieldKind;
  options?: readonly string[];
};

export type EditAction = {
  actionType: ActionType;
  label: string;
  fields: EditField[];
};

export const EDIT_ACTIONS: Record<EntityTable, EditAction[]> = {
  backlog_requests: [
    {
      actionType: "request.field_change",
      label: "Status / owner / target date",
      fields: [
        { key: "status", label: "Status", kind: "select", options: REQUEST_STATUS.options },
        { key: "assignedPmId", label: "Assigned PM", kind: "member" },
        { key: "confirmedDeliveryDate", label: "Confirmed delivery date", kind: "date" },
      ],
    },
  ],
  roadmap_features: [
    {
      actionType: "feature.status_change",
      label: "Status",
      fields: [
        { key: "status", label: "Status", kind: "select", options: FEATURE_STATUS.options },
      ],
    },
    {
      actionType: "feature.field_change",
      label: "Priority / owner / target date",
      fields: [
        { key: "priority", label: "Priority", kind: "text" },
        { key: "ownerUserId", label: "Owner", kind: "member" },
        { key: "targetDate", label: "Target date", kind: "date" },
      ],
    },
  ],
  projects: [
    {
      actionType: "project.brief_change",
      label: "Brief / description / teams",
      fields: [
        { key: "name", label: "Name", kind: "text" },
        { key: "publicDescription", label: "Public description", kind: "textarea" },
        {
          key: "participatingTeams",
          label: "Participating teams (comma-separated)",
          kind: "string-list",
        },
      ],
    },
    {
      actionType: "project.status_change",
      label: "Status / owner / dates / summary",
      fields: [
        { key: "status", label: "Status", kind: "select", options: PROJECT_STATUS.options },
        { key: "ownerUserId", label: "Owner", kind: "member" },
        { key: "targetDateStart", label: "Target start", kind: "date" },
        { key: "targetDateEnd", label: "Target end", kind: "date" },
        { key: "approvedSummary", label: "Approved summary", kind: "textarea" },
        {
          key: "publicNextActions",
          label: "Public next actions (comma-separated)",
          kind: "string-list",
        },
      ],
    },
    {
      actionType: "project.commercial_record",
      label: "Commercial notes",
      fields: [
        { key: "privateCommercialNotes", label: "Private commercial notes", kind: "textarea" },
      ],
    },
  ],
  project_tasks: [
    {
      actionType: "project.task.create_assign_change",
      label: "Title / owner / due date / status",
      fields: [
        { key: "title", label: "Title", kind: "text" },
        { key: "description", label: "Description", kind: "textarea" },
        { key: "ownerUserId", label: "Owner", kind: "member" },
        { key: "dueDate", label: "Due date", kind: "date" },
        {
          key: "status",
          label: "Status",
          kind: "select",
          options: ProjectTaskFields.shape.status.unwrap().options,
        },
      ],
    },
  ],
};
