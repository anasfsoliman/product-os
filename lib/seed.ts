import { emptyDelivery } from "./delivery.ts";
import {
  newFeature,
  generateDoc,
  type Feature,
  type Source,
  type State,
  type Prd,
} from "./domain.ts";
const source = (
  id: string,
  system: string,
  title: string,
  excerpt: string,
): Source => ({
  id,
  system,
  title,
  excerpt,
  date: "2026-10-29",
  owner: system === "Read.ai" ? "Demo product review" : "Demo stakeholder",
  synthetic: true,
});
const specs: {
  id: string;
  name: string;
  desc: string;
  squad: string;
  stage: Feature["stage"];
  health: Feature["health"];
  target: string;
  milestone: string;
  done: number;
  total: number;
  update: string;
  req: string;
}[] = [
  {
    id: "F-101",
    name: "Flexible points checkout",
    desc: "Give customers a clear way to apply loyalty points to eligible items during checkout.",
    squad: "Loyalty",
    stage: "Development",
    health: "On Track",
    target: "2026-11-12",
    milestone: "Checkout QA handoff",
    done: 5,
    total: 8,
    update:
      "Redemption calculation approved. Checkout implementation is progressing.",
    req: "Customers can apply points up to their balance and eligible cart value.",
  },
  {
    id: "F-102",
    name: "Campaign audiences",
    desc: "Help brand marketers target relevant customer groups without manual contact exports.",
    squad: "Growth",
    stage: "Development",
    health: "At Risk",
    target: "2026-11-06",
    milestone: "Audience rules sign-off",
    done: 3,
    total: 7,
    update:
      "Audience refresh behavior needs a product decision before implementation can finish.",
    req: "Brand marketers can preview a selected audience before scheduling a campaign.",
  },
  {
    id: "F-103",
    name: "Wallet loyalty cards",
    desc: "Let customers identify themselves in-store using a branded digital loyalty card.",
    squad: "Loyalty",
    stage: "Released",
    health: "On Track",
    target: "2026-10-27",
    milestone: "CS enablement handoff",
    done: 6,
    total: 6,
    update:
      "Pilot rollout complete. Customer Success guide is awaiting review.",
    req: "Customers can access their loyalty identity from a wallet card.",
  },
  {
    id: "F-104",
    name: "In-store earning guardrails",
    desc: "Make suspicious offline point earning visible to brand operations teams.",
    squad: "Core Platform",
    stage: "QA",
    health: "Blocked",
    target: "2026-11-03",
    milestone: "Resolve duplicate receipt rule",
    done: 4,
    total: 5,
    update:
      "QA is blocked on the expected behavior for repeated receipt identifiers.",
    req: "Repeated receipt identifiers are flagged for review before points are awarded.",
  },
  {
    id: "F-105",
    name: "Delivery live view",
    desc: "Help customers understand where their delivery is and what happens next.",
    squad: "Ordering",
    stage: "Design",
    health: "On Track",
    target: "2026-11-20",
    milestone: "Tracking states review",
    done: 0,
    total: 3,
    update:
      "Design is exploring tracking states and the unavailable-location fallback.",
    req: "Customers see the latest available delivery status and its timestamp.",
  },
  {
    id: "F-106",
    name: "Tier milestones",
    desc: "Give loyal customers a clear view of the next level and its rewards.",
    squad: "Loyalty",
    stage: "PRD",
    health: "On Track",
    target: "2026-11-26",
    milestone: "Approve product requirements",
    done: 0,
    total: 0,
    update: "First PRD draft ready for product review.",
    req: "Customers can view their current tier and the requirements for the next tier.",
  },
  {
    id: "F-107",
    name: "Offline QR check-in",
    desc: "Reduce customer identification effort at the point of sale.",
    squad: "Ordering",
    stage: "Discovery",
    health: "On Hold",
    target: "",
    milestone: "Confirm minimum scope",
    done: 0,
    total: 0,
    update:
      "Discovery is paused until the intended cashier workflow is clarified.",
    req: "Staff can identify a customer using a loyalty QR code.",
  },
];
export function createSeed(): State {
  const features: Feature[] = specs.map((s, i) => {
    const f = newFeature(s.name, s.desc);
    const sources = [
      source(
        `SRC-${i + 1}A`,
        i % 2 ? "Read.ai" : "Gmail",
        `${s.name}: stakeholder context`,
        `${s.update} This is fictional evidence created for prototype evaluation.`,
      ),
      source(
        `SRC-${i + 1}B`,
        "GitHub",
        `${s.name}: story review`,
        `Demo story discussion: ${s.req} No repository is connected.`,
      ),
    ];
    const reqs = [
      { id: `${s.id}-R01`, text: s.req, status: "Confirmed" as const },
      {
        id: `${s.id}-R02`,
        text: "Show an actionable message when the operation cannot be completed.",
        status: "Confirmed" as const,
      },
    ];
    const prd: Prd = {
      version: 1,
      status: s.stage === "PRD" ? "Draft" : "Approved",
      date: "2026-10-28T12:00:00Z",
      requirements: reqs,
      text: `# ${s.name}\n\n## Problem\n${s.desc}\n\n## Affected users\nBrand teams and customers using the relevant loyalty or ordering workflow.\n\n## Intended outcome\nComplete the workflow with clear feedback and fewer manual steps.\n\n## Hypothesis\nProposed: clearer workflow feedback will reduce avoidable support questions.\n\n## KPIs\nUnknown — no numeric targets agreed in this demo.\n\n## Scope\n${s.req}\n\n## Functional requirements\n${reqs.map((r) => `${r.id}: ${r.text}`).join("\n")}\n\n## Business rules\nUse the eligible customer context; do not silently apply unsupported behavior.\n\n## User flow\nOpen the feature → review available information → complete the action → receive feedback.\n\n## Edge cases\nUnavailable data, invalid input, repeated actions and interrupted sessions require clear feedback.\n\n## Out of scope\nNew external integrations and changes to unrelated workflows.\n\n## Dependencies\nDesign review and QA validation.\n\n## Open decisions\n${s.health !== "On Track" ? s.update : "Implementation availability and performance targets remain unverified."}\n\n## Evidence\n${sources.map((x) => `${x.id} — ${x.title} (synthetic)`).join("\n")}`,
    };
    const stories: Array<Feature["stories"][number]> = Array.from(
      { length: s.total },
      (_, j) => ({
        id: `${s.id}-ES${j + 1}`,
        title: [
          `Implement ${s.name.toLowerCase()} flow`,
          "Validate inputs and eligibility",
          "Handle unavailable data",
          "Display customer feedback",
          "Cover boundary conditions",
          "Track workflow state",
          "Review accessibility",
          "Complete integration contract",
        ][j],
        kind: "Engineering",
        status:
          j < s.done
            ? "Done"
            : j === s.done
              ? s.health === "Blocked"
                ? "Blocked"
                : "In progress"
              : "To do",
        assignee: ["Maya", "Omar", "Lina"][j % 3],
        requirementIds: [reqs[j % 2].id],
        description: s.req,
        ac: `GIVEN an eligible customer\nWHEN the workflow is completed\nTHEN the confirmed requirement is satisfied\n\n---\n\nGIVEN required data is unavailable\nWHEN the customer attempts the action\nTHEN an actionable message is displayed`,
        review: false,
      }),
    );
    stories.unshift({
      id: `${s.id}-DS1`,
      title: `Design ${s.name.toLowerCase()} states`,
      kind: "Design",
      status: i < 4 ? "Done" : "In progress",
      assignee: "Lina",
      requirementIds: [reqs[0].id],
      description:
        "Define the primary flow, empty states, error states and confirmation feedback.",
      ac: "GIVEN the approved user flow\nWHEN designs are reviewed\nTHEN primary, empty and error states are represented",
      review: false,
    });
    return {
      ...f,
      id: s.id,
      description: s.desc,
      squad: s.squad,
      priority: i === 1 || i === 3 ? "High" : "Medium",
      stage: s.stage,
      health: s.health,
      delivery: {
        ...emptyDelivery(),
        assessed: i !== 6,
        paused: s.health === "On Hold",
        evidence:
          i === 6
            ? []
            : [
                {
                  ref: sources[0].id,
                  detail:
                    "Synthetic reviewed delivery baseline for prototype testing.",
                },
              ],
        milestones: [
          {
            id: s.id + "-M1",
            name: s.milestone,
            status: "Pending",
            due: "",
            sequence: 1,
            stages: [],
            dependencyIds: [],
            storyIds: stories
              .filter((x) => x.status !== "Done")
              .map((x) => x.id),
            criticalPath: true,
            evidence: [
              {
                ref: sources[0].id,
                detail:
                  "Existing mock milestone; no milestone deadline supplied.",
              },
            ],
          },
        ],
        signals:
          s.health === "Blocked" || s.health === "At Risk"
            ? [
                {
                  id: s.id + "-risk",
                  kind: s.health === "Blocked" ? "blocker" : "decision",
                  title: s.update,
                  impact: s.health === "Blocked" ? "blocker" : "threat",
                  critical: true,
                  verification: "Verified",
                  resolved: false,
                  milestoneId: s.id + "-M1",
                  evidence: [
                    {
                      ref: sources[0].id,
                      detail:
                        s.update +
                        " (synthetic confirmed critical-path impact)",
                    },
                  ],
                  action:
                    s.health === "Blocked"
                      ? "Resolve the critical blocker before resuming the milestone."
                      : "Resolve the critical decision and reassess the delivery target.",
                },
              ]
            : [],
      },
      target: s.target,
      actual: s.stage === "Released" ? "2026-10-27" : "",
      milestone: s.milestone,
      update: s.update,
      updatedAt: `2026-10-${29 - i}T12:00:00Z`,
      sources,
      interview: {
        answers: {
          problem: s.desc,
          users: "Brand teams and customers",
          outcome: "Complete the workflow with clear feedback",
          ...(i !== 6
            ? {
                scope: s.req,
                exclusions: "New external integrations and unrelated workflows",
              }
            : {}),
        },
        confirmed: i !== 6,
        history: [],
      },
      draft:
        i === 6 ? { ...prd, text: "", status: "Draft", requirements: [] } : prd,
      approved: i === 5 || i === 6 ? null : structuredClone(prd),
      versions: i === 5 || i === 6 ? [] : [structuredClone(prd)],
      stories,
      dependencies:
        i === 3
          ? ["Product decision: duplicate receipt behavior"]
          : i === 1
            ? ["Confirm audience refresh behavior"]
            : [],
      qa: [
        {
          id: `${s.id}-QA1`,
          title: "Validate the primary customer flow",
          status: i === 2 ? "Passed" : i === 3 ? "Failed" : "Not run",
          requirementIds: [reqs[0].id],
          review: false,
        },
        {
          id: `${s.id}-QA2`,
          title: "Verify unavailable data and invalid input feedback",
          status: i === 2 ? "Passed" : "Not run",
          requirementIds: [reqs[1].id],
          review: false,
        },
      ],
      decisions: [
        {
          id: `${s.id}-D1`,
          text: "Keep initial scope focused on the primary workflow",
          rationale:
            "Validate the core behavior before expanding edge workflows.",
          owner: "You",
          date: "2026-10-28",
          sourceId: sources[0].id,
          requirementIds: [reqs[0].id],
          status: "Confirmed",
        },
      ],
      release: f.release.map((r, j) => ({ ...r, done: i === 2 && j < 4 })),
      rollout: i === 2 ? "Pilot" : "Not deployed",
      releaseApproval: i === 2,
      gtmPending: true,
    };
  });
  const state: State = {
    schema: 1,
    features,
    requests: [
      {
        id: "REQ-001",
        title: "Pause a scheduled campaign",
        problem:
          "Brand marketers need to stop scheduled campaigns when an offer or event changes.",
        users: "Brand marketers managing scheduled campaigns",
        outcome: "Prevent an outdated campaign from being sent",
        sources: [
          source(
            "DISC-01",
            "Gmail",
            "Campaign pause request",
            "A fictional brand marketer asks to pause a scheduled campaign before sending.",
          ),
          source(
            "DISC-02",
            "Read.ai",
            "Campaign operations review · 12:40",
            "The same fictional request was discussed during a review. These sources are grouped into one request.",
          ),
        ],
        classification: "Product request",
        status: "New",
        note: "Two sources consolidated. Minimum scope and cancellation timing are still unknown.",
      },
      {
        id: "REQ-002",
        title: "Explain points on refunded orders",
        problem:
          "Support teams cannot confidently explain the points balance after a partial refund.",
        users: "Customer Success and customers",
        outcome: "",
        sources: [
          source(
            "DISC-03",
            "Read.ai",
            "Support feedback · 08:15",
            "Fictional support review: clarify whether the request is a reporting improvement or a change in loyalty rules.",
          ),
        ],
        classification: "Needs clarification",
        status: "New",
        note: "Do not assume points reversal rules. Clarify the expected outcome first.",
      },
      {
        id: "REQ-003",
        title: "Find wallet download links",
        problem:
          "A demo brand manager asks where to find wallet download links.",
        users: "Brand managers",
        outcome: "Locate existing wallet setup guidance",
        sources: [
          source(
            "DISC-04",
            "Gmail",
            "Wallet setup question",
            "Fictional message asking how to find a download link. No new capability is established.",
          ),
        ],
        classification: "Existing capability question",
        status: "Reviewed",
        note: "May be resolved with existing guidance. Verify availability before proposing new work.",
      },
    ],
    todos: [],
    documents: [],
    activity: features.slice(0, 5).map((f, i) => ({
      id: `ACT-${i}`,
      featureId: f.id,
      title: [
        "Checkout scope confirmed",
        "Audience decision requested",
        "Wallet cards released to pilot",
        "QA blocker surfaced",
        "Tracking designs updated",
      ][i],
      detail: f.update,
      date: `2026-10-29T${14 - i}:00:00Z`,
      source: f.sources[0].system,
    })),
    settings: { name: "Alex Demo", workspace: "Product workspace" },
    lastRun: null,
  };
  state.documents = [
    {
      id: "DOC-101",
      featureId: features[2].id,
      type: "Customer Success enablement",
      title: "Wallet loyalty cards · CS guide",
      text: generateDoc(features[2], "Customer Success enablement"),
      version: 1,
      status: "Draft",
      review: false,
      date: "2026-10-29",
      sourceVersion: 1,
      history: [],
    },
  ];
  return state;
}
