import "server-only";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { db, audit } from "./db.ts";
import { digest, seal, unseal } from "./crypto.ts";
import { claimProposal } from "./persistence.ts";

export type LinkCandidate = {
  tier: "explicit" | "label" | "content";
  linkedType: "request" | "feature" | "project";
  linkedId: string;
  linkedTitle: string;
  evidence: string;
};

// Resolution order (PRD: explicit identifiers/labels first, else content match) —
// ALL tiers require the same PM approval regardless of confidence; tier only
// affects which candidate is suggested first, never whether approval is needed.
export async function findLinkCandidates(
  workspaceId: string,
  title: string,
  excerpt: string,
): Promise<LinkCandidate[]> {
  const haystack = (title + " " + excerpt).toLowerCase();
  const candidates: LinkCandidate[] = [];

  // Archived/deleted/merged-away records are never candidates to link a new
  // GitHub story against.
  const { rows: requests } = await db().query(
    "SELECT id,reference,title FROM backlog_requests WHERE workspace_id=$1 AND archived_at IS NULL AND deleted_at IS NULL AND merged_into_id IS NULL",
    [workspaceId],
  );
  for (const r of requests) {
    if (haystack.includes(String(r.reference).toLowerCase()))
      candidates.push({
        tier: "explicit",
        linkedType: "request",
        linkedId: r.id,
        linkedTitle: r.title,
        evidence: `Issue references ${r.reference} explicitly.`,
      });
  }

  const { rows: features } = await db().query(
    "SELECT id,name FROM roadmap_features WHERE workspace_id=$1 AND archived_at IS NULL AND deleted_at IS NULL AND merged_into_id IS NULL",
    [workspaceId],
  );
  for (const f of features) {
    const name = String(f.name).toLowerCase();
    if (!name) continue;
    if (candidates.some((c) => c.linkedType === "feature" && c.linkedId === f.id))
      continue;
    if (haystack.includes(name))
      candidates.push({
        tier: "content",
        linkedType: "feature",
        linkedId: f.id,
        linkedTitle: f.name,
        evidence: `Issue title/body mentions feature name "${f.name}".`,
      });
  }

  const { rows: projects } = await db().query(
    "SELECT id,name FROM projects WHERE workspace_id=$1 AND archived_at IS NULL AND deleted_at IS NULL AND merged_into_id IS NULL",
    [workspaceId],
  );
  for (const p of projects) {
    const name = String(p.name).toLowerCase();
    if (!name) continue;
    if (haystack.includes(name))
      candidates.push({
        tier: "content",
        linkedType: "project",
        linkedId: p.id,
        linkedTitle: p.name,
        evidence: `Issue title/body mentions project name "${p.name}".`,
      });
  }

  return candidates;
}

export async function candidatesForSourceRecord(
  workspaceId: string,
  sourceRecordId: string,
) {
  const { rows } = await db().query(
    "SELECT title,excerpt FROM source_records WHERE id=$1 AND provider='github'",
    [sourceRecordId],
  );
  if (!rows.length) throw Error("not_found");
  return findLinkCandidates(workspaceId, rows[0].title, rows[0].excerpt);
}

// GitHub source_records are shared/owner-scoped (no workspace_id column), so this
// reflects the single-shared-workspace deployment model (see PUBLIC_WORKSPACE_ID)
// rather than per-workspace scoping.
export async function unmatchedGithubStories() {
  const { rows } = await db().query(
    `SELECT sr.id, sr.external_id, sr.title, sr.url, sr.occurred_at
     FROM source_records sr
     WHERE sr.provider='github' AND sr.visibility='shared'
       AND NOT EXISTS (SELECT 1 FROM github_story_links gsl WHERE gsl.source_record_id = sr.id)
     ORDER BY sr.occurred_at DESC NULLS LAST`,
  );
  return rows;
}

type LinkProposal = {
  kind: "github.story.link";
  sourceRecordId: string;
  linkedType: "request" | "feature" | "project";
  linkedId: string;
  rationale: string;
};

const ProposeLinkInput = z
  .object({
    sourceRecordId: z.string().uuid(),
    linkedType: z.enum(["request", "feature", "project"]),
    linkedId: z.string().uuid(),
    rationale: z.string().min(1).max(500),
  })
  .strict();

export async function proposeGithubStoryLink(user: string, body: unknown) {
  const input = ProposeLinkInput.parse(body);
  const { rows } = await db().query(
    "SELECT id FROM source_records WHERE id=$1 AND provider='github'",
    [input.sourceRecordId],
  );
  if (!rows.length) throw Error("not_found");
  const proposal: LinkProposal = {
    kind: "github.story.link",
    sourceRecordId: input.sourceRecordId,
    linkedType: input.linkedType,
    linkedId: input.linkedId,
    rationale: input.rationale,
  };
  const id = randomUUID();
  const hash = digest(JSON.stringify(proposal));
  await db().query(
    "INSERT INTO write_proposals(id,user_id,encrypted_payload,payload_hash) VALUES($1,$2,$3,$4)",
    [id, user, seal(proposal, user + ":proposal"), hash],
  );
  await audit(user, "github.link.proposed", {
    proposalId: id,
    sourceRecordId: input.sourceRecordId,
    linkedType: input.linkedType,
    linkedId: input.linkedId,
  });
  return { id, hash, proposal, expiresInMinutes: 15 };
}

export async function executeGithubStoryLink(
  user: string,
  id: string,
  hash: string,
  approved: boolean,
) {
  if (approved !== true) throw Error("approval_required");
  const encrypted = await claimProposal(
    (sql, values) => db().query(sql, values),
    user,
    id,
    hash,
    approved,
  );
  const p = unseal<LinkProposal>(encrypted, user + ":proposal");
  try {
    const linkTable =
      p.linkedType === "request"
        ? "backlog_requests"
        : p.linkedType === "feature"
          ? "roadmap_features"
          : "projects";
    const target = await db().query(`SELECT id FROM ${linkTable} WHERE id=$1`, [
      p.linkedId,
    ]);
    if (!target.rows.length) throw Error("not_found");
    // Idempotent: re-approving (e.g. a duplicate click) inserts nothing new.
    await db().query(
      "INSERT INTO github_story_links(source_record_id,linked_type,linked_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
      [p.sourceRecordId, p.linkedType, p.linkedId],
    );
    await db().query(
      "UPDATE write_proposals SET status='succeeded',result=$3 WHERE id=$1 AND user_id=$2",
      [id, user, JSON.stringify({ linkedType: p.linkedType, linkedId: p.linkedId })],
    );
    await audit(user, "github.link.succeeded", { proposalId: id });
    return { status: "succeeded" };
  } catch (error) {
    await db().query(
      "UPDATE write_proposals SET status='conflict' WHERE id=$1 AND user_id=$2",
      [id, user],
    );
    throw error;
  }
}
