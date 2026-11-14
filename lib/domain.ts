import { lifecycleSteps } from "./lifecycle.ts";
import { outstandingActions, portfolioVisible } from "./actions.ts";
import { emptyDelivery, assessDelivery } from "./delivery.ts";
import type {
  DeliveryPlan,
  StoryDelivery,
  RiskConfig,
  TaskOrdering,
} from "./delivery.ts";
export const STAGES = [
  "Idea", "Discovery", "PRD", "Alignment", "Estimation", "Design",
  "Development", "UX Review", "QA", "UAT", "GTM", "Ready for release",
  "In Release", "Released",
] as const;
export type Stage = (typeof STAGES)[number];
export const HEALTH = [
  "On Track",
  "At Risk",
  "Blocked",
  "On Hold",
  "Needs Assessment",
] as const;
export type Health = (typeof HEALTH)[number];
export const DOC_TYPES = [
  "Internal documentation",
  "External documentation",
  "Marketing brief",
  "Release notes",
  "Feature announcement",
  "Sales enablement",
  "Customer Success enablement",
] as const;
export type DocType = (typeof DOC_TYPES)[number];
export type Source = {
  id: string;
  system: string;
  title: string;
  excerpt: string;
  date: string;
  owner: string;
  synthetic: true;
};
export type Requirement = {
  id: string;
  text: string;
  status:
    "Confirmed" | "Proposed" | "Assumption" | "Open question" | "Deprecated";
};
export type Prd = {
  version: number;
  text: string;
  requirements: Requirement[];
  status: "Draft" | "Approved";
  date: string;
};
export type Story = {
  delivery?: StoryDelivery;
  id: string;
  title: string;
  kind: "Design" | "Engineering";
  status: "To do" | "In progress" | "Done" | "Blocked";
  assignee: string;
  requirementIds: string[];
  description: string;
  ac: string;
  review: boolean;
};
export type QA = {
  id: string;
  title: string;
  status: "Not run" | "Passed" | "Failed";
  requirementIds: string[];
  review: boolean;
};
export type Decision = {
  id: string;
  text: string;
  rationale: string;
  owner: string;
  date: string;
  sourceId: string;
  requirementIds: string[];
  status: "Proposed" | "Confirmed";
};
export type InterviewKey =
  "problem" | "users" | "outcome" | "scope" | "exclusions";
export type Interview = {
  answers: Partial<Record<InterviewKey, string>>;
  confirmed: boolean;
  history: { question: string; answer: string }[];
};
export type Feature = {
  sourceActions?: { id: string; text: string; sourceId: string; url: string; done: boolean }[];
  delivery?: DeliveryPlan;
  id: string;
  name: string;
  description: string;
  squad: string;
  owner: string;
  priority: "High" | "Medium" | "Low";
  stage: Stage;
  health: Health;
  target: string;
  actual: string;
  milestone: string;
  update: string;
  updatedAt: string;
  dependencies: string[];
  sources: Source[];
  interview: Interview;
  draft: Prd;
  approved: Prd | null;
  versions: Prd[];
  stories: Story[];
  qa: QA[];
  decisions: Decision[];
  release: { label: string; done: boolean }[];
  rollout: string;
  releaseApproval: boolean;
  gtmPending: boolean;
};
export type Request = {
  id: string;
  title: string;
  problem: string;
  users: string;
  outcome: string;
  sources: Source[];
  classification:
    "Product request" | "Existing capability question" | "Needs clarification";
  status: "New" | "Reviewed" | "Dismissed" | "Promoted";
  featureId?: string;
  note: string;
};
export type Todo = {
  critical?: boolean;
  actionKey?: string;
  id: string;
  title: string;
  description: string;
  action: string;
  featureId: string;
  requester: string;
  identified: string;
  due: string;
  priority: "High" | "Medium" | "Low";
  reason: string;
  sourceIds: string[];
  status: "Suggested" | "Accepted" | "Dismissed" | "Complete";
};
export type Document = {
  id: string;
  featureId: string;
  type: DocType;
  title: string;
  text: string;
  version: number;
  status: "Draft" | "Approved";
  review: boolean;
  date: string;
  sourceVersion: number | null;
  history: { version: number; text: string; date: string }[];
};
export type Activity = {
  id: string;
  featureId: string;
  title: string;
  detail: string;
  date: string;
  source: string;
};
export type State = {
  riskConfig?: RiskConfig;
  taskOrder?: TaskOrdering;
  schema: 1;
  features: Feature[];
  requests: Request[];
  todos: Todo[];
  documents: Document[];
  activity: Activity[];
  settings: { name: string; workspace: string };
  lastRun: string | null;
};
export const id = (prefix: string) =>
  `${prefix}-${globalThis.crypto.randomUUID().slice(0, 8)}`;
export const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
export const now = () => new Date().toISOString();
export function progress(f: Feature) {
  const a = f.stories.filter((s) => s.kind === "Engineering");
  return { done: a.filter((s) => s.status === "Done").length, total: a.length };
}
export function openFeature(f: Feature) {
  return (
    (f.stage !== "Released" ||
      f.gtmPending ||
      f.rollout !== "General availability" ||
      f.release.some((c) => !c.done))
  );
}
export function nextQuestion(
  i: Interview,
): { key: InterviewKey; question: string; hint: string } | null {
  const questions: { key: InterviewKey; question: string; hint: string }[] = [
    {
      key: "problem",
      question: "What problem are we solving, and what happens today?",
      hint: "Describe the friction or unmet need before choosing a solution.",
    },
    {
      key: "users",
      question: "Who experiences this problem, and in which workflow?",
      hint: "Name the user or team and where they encounter the issue.",
    },
    {
      key: "outcome",
      question: "What should become possible when this problem is solved?",
      hint: "Describe an observable outcome. Leave numeric targets unknown unless agreed.",
    },
    {
      key: "scope",
      question: `What is the smallest scope that addresses ${i.answers.problem ? "this problem" : "the need"}?`,
      hint: "State what must be included. We will record exclusions next.",
    },
    {
      key: "exclusions",
      question: "What should stay outside this version?",
      hint: "Explicit exclusions help prevent accidental expansion. You can say “No exclusions” if intentional.",
    },
  ];
  return (
    questions.find(
      (q) =>
        !i.answers[q.key]?.trim() ||
        /^(unknown|not sure|i don.t know|tbd|skip)[.!? ]*$/i.test(
          i.answers[q.key]!.trim(),
        ),
    ) || null
  );
}
export function answerInterview(f: Feature, answer: string): Feature {
  const q = nextQuestion(f.interview);
  if (!q)
    throw Error(
      "All material questions have answers. Review and confirm scope.",
    );
  if (
    answer.trim().length < 8 ||
    /^(unknown|not sure|i don.t know|tbd|skip)[.!? ]*$/i.test(answer.trim())
  )
    throw Error(
      "This remains a material gap. Add an answer or resume when the decision is available.",
    );
  return {
    ...f,
    interview: {
      answers: { ...f.interview.answers, [q.key]: answer.trim() },
      confirmed: false,
      history: [
        ...f.interview.history,
        { question: q.question, answer: answer.trim() },
      ],
    },
  };
}
export function draftPRD(f: Feature): Prd {
  if (nextQuestion(f.interview) || !f.interview.confirmed)
    throw Error(
      "Resolve material gaps and explicitly confirm scope before drafting.",
    );
  const a = f.interview.answers;
  if (f.draft.text) {
    const version = (f.approved?.version || f.draft.version) + 1;
    return {
      ...structuredClone(f.draft),
      version,
      status: "Draft",
      date: now(),
      text:
        f.draft.text +
        `\n\n## Proposed discovery revision — v${version}\nHuman-authored content above is preserved. Reconcile this confirmed interview scope with the requirement registry before approving.\nProblem: ${a.problem}\nAffected users: ${a.users}\nOutcome: ${a.outcome}\nScope: ${a.scope}\nExclusions: ${a.exclusions}`,
    };
  }
  const requirements: Requirement[] = [
    { id: `${f.id}-R01`, text: a.scope!, status: "Confirmed" },
  ];
  return {
    version: f.approved ? f.approved.version + 1 : f.draft.version,
    status: "Draft",
    date: now(),
    requirements,
    text: `# ${f.name}\n\n## Problem and context\n${a.problem}\n\n## Affected users\n${a.users}\n\n## Intended outcome\n${a.outcome}\n\n## Hypothesis\nProposed: addressing the confirmed scope will enable the intended outcome. Validate before claiming impact.\n\n## KPIs\nUnknown — targets have not been agreed.\n\n## Confirmed scope\n${a.scope}\n\n## Out of scope\n${a.exclusions}\n\n## Functional requirements\n${requirements.map((r) => `${r.id}: ${r.text}`).join("\n")}\n\n## Business rules and user flows\nDetailed rules and flows remain to be specified during review.\n\n## Acceptance criteria\nGIVEN ${a.users}\nWHEN the confirmed workflow is used\nTHEN ${a.outcome}\n\n## Dependencies and edge cases\n${f.dependencies.length ? f.dependencies.join("\n") : "Unknown — review dependencies and edge cases before approval."}\n\n## Open decisions\nNo KPI, delivery date or implementation estimate is inferred.\n\n## Evidence\n${f.sources.map((s) => `${s.id} — ${s.title} (synthetic example)`).join("\n") || "User-confirmed interview answers."}`,
  };
}
export function syncRequirements(
  text: string,
  requirements: Requirement[],
): string {
  const block =
    "## Functional requirements\n" +
    requirements.map((r) => `${r.id} [${r.status}]: ${r.text}`).join("\n") +
    "\n\n";
  const pattern =
    /^## Functional requirements\s*\n[\s\S]*?(?=^## |$(?![\s\S]))/im;
  return pattern.test(text)
    ? text.replace(pattern, () => block)
    : text + "\n\n" + block;
}
export function revise(
  f: Feature,
  text: string,
  requirements: Requirement[],
): Feature {
  const changed =
    JSON.stringify(requirements) !== JSON.stringify(f.draft.requirements) ||
    text !== f.draft.text;
  if (!changed) return f;
  text = syncRequirements(text, requirements);
  return {
    ...f,
    draft: {
      ...f.draft,
      text,
      requirements,
      status: "Draft",
      date: now(),
      version: f.approved ? f.approved.version + 1 : f.draft.version,
    },
    stories: f.stories.map((s) => ({ ...s, review: !!f.approved || s.review })),
    qa: f.qa.map((q) => ({ ...q, review: !!f.approved || q.review })),
  };
}
export function approvePrd(f: Feature): Feature {
  if (!f.draft.text.trim() || !f.draft.requirements.length)
    throw Error("Add a PRD and at least one requirement before approval.");
  if (f.draft.requirements.some((r) => !r.text.trim()))
    throw Error("Requirements must contain text.");
  if (f.draft.requirements.some((r) => r.status === "Open question"))
    throw Error(
      "Resolve requirements marked as open questions before approval.",
    );
  const approved: Prd = {
    ...structuredClone(f.draft),
    status: "Approved",
    date: now(),
  };
  return {
    ...f,
    approved,
    draft: structuredClone(approved),
    versions: [
      ...f.versions.filter((v) => v.version !== approved.version),
      approved,
    ],
  };
}
export function transition(f: Feature, stage: Stage, reason: string): Feature {
  if (stage === f.stage) return f;
  if (!reason.trim()) throw Error("Record a reason for this lifecycle change.");
  return {
    ...f,
    stage,
    actual: stage === "Released" && !f.actual ? today() : f.actual,
    updatedAt: now(),
    update: reason,
  };
}
export function promote(request: Request): Feature {
  if (request.status === "Promoted")
    throw Error("This request already has a feature.");
  const f = newFeature(request.title, request.problem);
  return {
    ...f,
    stage: "Discovery",
    sources: request.sources,
    interview: {
      answers: {
        problem: request.problem,
        ...(request.users ? { users: request.users } : {}),
        ...(request.outcome ? { outcome: request.outcome } : {}),
      },
      confirmed: false,
      history: [],
    },
  };
}
export function newFeature(name: string, description: string): Feature {
  if (!name.trim()) throw Error("A feature name is required.");
  const featureId = id("F");
  return {
    id: featureId,
    name: name.trim(),
    description,
    squad: "Unassigned",
    owner: "You",
    priority: "Medium",
    stage: "Idea",
    health: "Needs Assessment",
    delivery: {
      ...emptyDelivery(),
      lifecycleVersion: 1,
      milestones: lifecycleSteps(featureId),
      lifecycleHistory: [],
    },
    target: "",
    actual: "",
    milestone: "",
    update: "Feature created",
    updatedAt: now(),
    dependencies: [],
    sources: [],
    interview: {
      answers: description ? { problem: description } : {},
      confirmed: false,
      history: [],
    },
    draft: {
      version: 1,
      text: "",
      requirements: [],
      status: "Draft",
      date: now(),
    },
    approved: null,
    versions: [],
    stories: [],
    qa: [],
    decisions: [],
    release: [
      { label: "QA complete", done: false },
      { label: "Release approved", done: false },
      { label: "Pilot rollout", done: false },
      { label: "General availability", done: false },
      { label: "Documentation and enablement ready", done: false },
    ],
    rollout: "Not deployed",
    releaseApproval: false,
    gtmPending: true,
  };
}
export function generateTodos(state: State): Todo[] {
  const seen = new Set(state.todos.flatMap((t) => [t.id, t.actionKey || t.id]));
  const candidates: Todo[] = [];
  for (const f of state.features.filter((f) => portfolioVisible(state, f))) {
    for (const a of outstandingActions(state, f)) {
      if (seen.has(a.key) || a.taskId) continue;
      seen.add(a.key);
      candidates.push({
        id: a.key,
        actionKey: a.key,
        critical: a.critical,
        title: a.title,
        description: a.detail,
        action: a.detail,
        featureId: f.id,
        requester: "Product OS rules",
        identified: today(),
        due: "",
        priority: a.critical || a.overdue ? "High" : "Medium",
        reason:
          "Action identified from recorded evidence; review before accepting.",
        sourceIds: a.sourceIds,
        status: "Suggested",
      });
    }
  }
  return [...state.todos, ...candidates];
}
export function generateStories(f: Feature): Story[] {
  if (!f.approved) throw Error("Approve a PRD before generating stories.");
  return f.approved.requirements
    .filter((r) => r.status === "Confirmed")
    .flatMap((r) =>
      (["Design", "Engineering"] as const).map((kind) => ({
        id: `${r.id}-${kind === "Design" ? "DS" : "ES"}`,
        title: `${kind === "Design" ? "Design" : "Implement"}: ${r.text.slice(0, 95)}`,
        kind,
        status: "To do" as const,
        assignee: "Unassigned",
        requirementIds: [r.id],
        description: `Context: ${f.description}\n\nRequirement: ${r.text}`,
        ac: `GIVEN the users and context defined in the approved PRD\nWHEN ${r.text}\nTHEN the approved requirement is satisfied\n\n---\n\nReview and refine these simulated acceptance criteria before use.`,
        review: true,
      })),
    )
    .filter((s) => !f.stories.some((x) => x.id === s.id));
}
export function generateDoc(f: Feature, type: DocType): string {
  const req =
    f.approved?.requirements
      .filter((r) => r.status === "Confirmed")
      .map((r) => `- ${r.text} (${r.id})`)
      .join("\n") || "Unknown — no approved requirements available.";
  const context = f.interview.answers;
  const intro = `# ${f.name} — ${type}\n\n> Simulated draft · review before use. Approved requirements describe intent; live implementation has not been verified.\n\n`;
  const evidence = `\n\n## Evidence and review\nSource PRD: ${f.approved ? `approved v${f.approved.version}` : "not approved"}.\n${f.sources.map((s) => `${s.id}: ${s.title} (synthetic)`).join("\n")}\n\nUnverified: implementation, availability, eligibility, configuration paths and performance claims.\nPublication: not connected.`;
  if (type === "Marketing brief")
    return (
      intro +
      `## Background\n${f.description}\n\n## Objective\n${context.outcome || "Unknown — agree the marketing objective."}\n\n## Key Messages\nProposed: make the confirmed workflow easier for its intended users. Refine messaging after implementation review.\n\n## Target Audience\n${context.users || "Unknown — confirm target audience."}\n\n## Core Story\n${context.problem || f.description}\n\n## Customer Flow\nUnknown — confirm verified customer steps.\n\n## Key Value Propositions\nBased on the intended scope:\n${req}\n\n## How Brands Set Up the Feature\nUnknown — verify configuration steps.\n\n## Key Differentiators\nUnknown — substantiate before making comparisons.\n\n## Audience Variants\nConfirm whether separate messaging is needed for existing brands and prospects.\n\n## Marketing Guardrails\nDo not claim deployment, universal eligibility, integrations, guaranteed results, or unverified capabilities.` +
      evidence
    );
  if (type === "Internal documentation")
    return (
      intro +
      `## Overview\n${f.description}\n\n## Confirmed Product Behavior\n${req}\n\n## Configuration\nUnknown — verify available settings and defaults.\n\n## Business Rules\n${context.scope || "Review the approved requirements."}\n\n## Application Flows\nUnknown — verify Management App, customer and Waiter flows as applicable.\n\n## Exceptions and Constraints\n${context.exclusions || "Unknown — confirm exceptions."}\n\n## Monitoring and Support\nUnknown — confirm report fields, troubleshooting and operational ownership.` +
      evidence
    );
  if (type === "External documentation")
    return (
      intro +
      `## Overview\n${f.description}\n\n## Setting Up the Feature\nUnknown — verify customer-facing configuration steps.\n\n## What You Can Do\nApproved intent, pending implementation verification:\n${req}\n\n## Customer Experience\n${context.outcome || "Unknown — verify the customer experience."}\n\n## Monitoring\nUnknown — confirm accessible reports and fields.\n\n## Important Notes\n${context.exclusions || "Confirm eligibility and limitations before publication."}` +
      evidence
    );
  return (
    intro +
    `## Overview\n${f.description}\n\n## Intended Audience\n${context.users || "Unknown — confirm audience."}\n\n## What Is Included\n${req}\n\n## Availability and Rollout\nDemo lifecycle: ${f.stage}. ${f.actual ? `Recorded demo release date: ${f.actual}.` : "No actual release date recorded."}\n\n## Customer Value\n${context.outcome || "Unknown — confirm outcome."}\n\n## Next Steps\nReview product accuracy, eligibility, support guidance and rollout before approval.` +
    evidence
  );
}
export function attention(f: Feature): string | null {
  if (f.health === "Blocked") return assessDelivery(f).feature.summary;
  if (f.health === "At Risk") return assessDelivery(f).feature.summary;
  if (f.stage === "Released" && f.gtmPending)
    return "Released, with launch material still outstanding";
  if (f.draft.status === "Draft" && f.draft.text)
    return `PRD v${f.draft.version} is awaiting your review`;
  return null;
}
export function assistantAnswer(
  prompt: string,
  state: State,
  feature?: Feature,
): string {
  const q = prompt.toLowerCase();
  const fs = feature ? [feature] : state.features;
  if (/risk|block|release/.test(q))
    return (
      fs
        .filter((f) =>
          /release/.test(q)
            ? attention(f)
            : ["At Risk", "Blocked"].includes(f.health),
        )
        .map(
          (f) =>
            `${f.name} — ${f.health}. ${attention(f)} Evidence: ${f.sources.map((s) => s.id).join(", ") || "local feature record"}.`,
        )
        .join("\n\n") ||
      "No recorded risks in this context. This does not establish release readiness."
    );
  if (/gtm|document/.test(q))
    return (
      fs
        .filter((f) => f.gtmPending)
        .map(
          (f) =>
            `${f.name}: launch work remains; ${state.documents.filter((d) => d.featureId === f.id).length} local document drafts. Evidence: feature release checklist.`,
        )
        .join("\n\n") || "No pending GTM work is recorded."
    );
  if (/changed|week/.test(q))
    return (
      state.activity
        .filter((a) => !feature || a.featureId === feature.id)
        .slice(0, 5)
        .map((a) => `${a.title}: ${a.detail} (${a.source})`)
        .join("\n\n") || "No activity recorded."
    );
  if (/waiting|attention|todo|to-do/.test(q))
    return (
      fs
        .filter((f) => attention(f))
        .map((f) => `${f.name}: ${attention(f)}`)
        .join("\n\n") || "No recorded items need attention."
    );
  if (feature || /summari|progress/.test(q)) {
    const matches = feature
      ? fs
      : fs.filter((f) => q.includes(f.name.toLowerCase()));
    if (matches.length)
      return matches
        .map(
          (f) =>
            `${f.name}: ${f.stage}, ${f.health}. ${progress(f).done}/${progress(f).total} engineering stories complete. Next: ${f.milestone}. ${f.update}`,
        )
        .join("\n\n");
  }
  return "This prototype uses deterministic sample responses, not a live language model. Ask about risks, this week’s changes, pending GTM work or items waiting for you. Open a feature for a contextual progress summary.";
}
