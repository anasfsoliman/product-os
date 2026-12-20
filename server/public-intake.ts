import "server-only";
import { z } from "zod";
import { db, audit, publicRateLimit } from "./db.ts";
import { digest } from "./crypto.ts";
import { publicWorkspaceId } from "./public-api.ts";

const Intake = z
  .object({
    requesterName: z.string().trim().min(1).max(120),
    requestingTeam: z.string().trim().min(1).max(120),
    title: z.string().trim().min(3).max(140),
    problem: z.string().trim().min(10).max(4000),
    expectedOutcome: z.string().trim().min(10).max(4000),
    clientOrBrand: z.string().trim().max(120).optional(),
    requestedDeadline: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    deadlineReason: z.string().trim().max(1000).optional(),
    links: z.array(z.string().url().max(2000)).max(10).optional(),
    // Honeypot: never rendered visibly to a real visitor, so it should stay empty.
    // Deliberately accepts ANY string here (not z.literal("")) — if this were
    // restricted to the empty string, a bot that fills it would get rejected by
    // zod validation before the application-level check below ever ran, which
    // would both leak the detection signal in the error response and skip writing
    // the fake-success path entirely.
    website: z.string().max(200).optional(),
  })
  .strict();

async function resolveAssignment(workspaceId: string, team: string) {
  const { rows } = await db().query(
    "SELECT requesting_team_pattern, category, assignee_user_id FROM intake_routing_rules WHERE workspace_id=$1 ORDER BY priority ASC",
    [workspaceId],
  );
  const match = rows.find(
    (r: any) =>
      !r.requesting_team_pattern ||
      r.requesting_team_pattern.toLowerCase() === team.toLowerCase(),
  );
  if (match)
    return {
      category: match.category as string,
      assigneeUserId: match.assignee_user_id as string,
    };
  const { rows: fallback } = await db().query(
    "SELECT assignee_user_id FROM intake_default_pm WHERE workspace_id=$1",
    [workspaceId],
  );
  return {
    category: "Uncategorized",
    assigneeUserId: (fallback[0]?.assignee_user_id as string) ?? null,
  };
}

function ipBucketKey(req: Request) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const dayBucket = Math.floor(Date.now() / 86400000);
  return digest(ip + ":" + dayBucket);
}

// Public, no-login request intake (PRD §6). No related-project field, no requester
// email, no natural-language free-text routing — exactly the required/optional
// fields the PRD specifies, enforced with .strict() so an unexpected field is a 400
// rather than silently accepted.
export async function submitIntake(req: Request) {
  // Anonymous and unauthenticated: bound the body size before parsing, unlike the
  // logged-in dispatcher which only needs this as a secondary guard.
  const text = await req.text();
  if (text.length > 50000) throw Error("invalid_request");
  const body = Intake.parse(text ? JSON.parse(text) : {});
  if (body.website) {
    // Never write a row for a bot; a 201 with no side effect doesn't teach it
    // which field tripped detection.
    return { reference: "REQ-000000", status: "Pending alignment" };
  }
  await publicRateLimit(ipBucketKey(req), "intake", 5);
  const workspaceId = publicWorkspaceId();
  const { category, assigneeUserId } = await resolveAssignment(
    workspaceId,
    body.requestingTeam,
  );
  const { rows } = await db().query(
    `INSERT INTO backlog_requests(
       workspace_id, title, requester_name, requesting_team, category,
       problem, expected_outcome, client_or_brand, requested_deadline,
       deadline_reason, supporting_links, origin, assigned_pm_id, status
     ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'public_form',$12,'Pending alignment')
     RETURNING id, reference`,
    [
      workspaceId,
      body.title,
      body.requesterName,
      body.requestingTeam,
      category,
      body.problem,
      body.expectedOutcome,
      body.clientOrBrand ?? null,
      body.requestedDeadline ?? null,
      body.deadlineReason ?? null,
      body.links ?? [],
      assigneeUserId,
    ],
  );
  // Logging never includes problem/expectedOutcome text — only routing metadata.
  await audit(null, "intake.submitted", {
    workspaceId,
    requestId: rows[0].id,
    reference: rows[0].reference,
    requestingTeam: body.requestingTeam,
    category,
    unassigned: !assigneeUserId,
  });
  return {
    reference: rows[0].reference as string,
    backlogUrl: `/backlog?focus=${rows[0].reference}`,
    status: "Pending alignment",
    category,
  };
}
