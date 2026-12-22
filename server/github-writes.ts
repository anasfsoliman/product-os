import "server-only";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { db, audit } from "./db.ts";
import { digest, seal, unseal } from "./crypto.ts";
import { claimProposal } from "./persistence.ts";
import { githubRest } from "./connectors/github.ts";
import { ProviderError } from "./http.ts";
import {
  labelCatalogHash,
  issueLabelsHash,
  type GithubLabel,
} from "../lib/github-label-hash.ts";
import { GithubStoryCreateInput } from "../lib/github-story-schema.ts";

type LabelProposal = {
  kind: "github.label.apply";
  repositoryId: string;
  repositoryFullName: string;
  issueNumber: number;
  label: { name: string; color?: string; description?: string; mode: "reuse" | "create" };
  rationale: string;
  sourceStoryIds: string[];
  snapshot: { issueLabelsHash: string; repoLabelCatalogHash: string };
};

const PrepareLabelInput = z
  .object({
    repositoryFullName: z.string().regex(/^[^/]+\/[^/]+$/),
    repositoryId: z.string().min(1),
    issueNumber: z.number().int().positive(),
    labelName: z.string().min(1).max(50),
    rationale: z.string().min(1).max(1000),
    sourceStoryIds: z.array(z.string()).default([]),
  })
  .strict();

// Reuse-first: prefer an existing repo label whose name matches exactly (case
// insensitive); only propose creating a new one if nothing fits.
export async function prepareGithubLabelWrite(user: string, body: unknown) {
  const input = PrepareLabelInput.parse(body);
  const [owner, repo] = input.repositoryFullName.split("/");
  const repoLabels: GithubLabel[] = await githubRest(
    user,
    `/repos/${owner}/${repo}/labels?per_page=100`,
  );
  const issueLabels: GithubLabel[] = await githubRest(
    user,
    `/repos/${owner}/${repo}/issues/${input.issueNumber}/labels?per_page=100`,
  );
  const existing = repoLabels.find(
    (l) => l.name.toLowerCase() === input.labelName.toLowerCase(),
  );
  const proposal: LabelProposal = {
    kind: "github.label.apply",
    repositoryId: input.repositoryId,
    repositoryFullName: input.repositoryFullName,
    issueNumber: input.issueNumber,
    label: existing
      ? { name: existing.name, mode: "reuse" }
      : { name: input.labelName, color: "cfd3d7", mode: "create" },
    rationale: input.rationale,
    sourceStoryIds: input.sourceStoryIds,
    snapshot: {
      issueLabelsHash: issueLabelsHash(issueLabels),
      repoLabelCatalogHash: labelCatalogHash(repoLabels),
    },
  };
  const id = randomUUID();
  const hash = digest(JSON.stringify(proposal));
  await db().query(
    "INSERT INTO write_proposals(id,user_id,encrypted_payload,payload_hash) VALUES($1,$2,$3,$4)",
    [id, user, seal(proposal, user + ":proposal"), hash],
  );
  await audit(user, "github.label.proposed", {
    proposalId: id,
    repositoryFullName: input.repositoryFullName,
    issueNumber: input.issueNumber,
    mode: proposal.label.mode,
  });
  return { id, hash, proposal, expiresInMinutes: 15 };
}

export async function executeGithubLabelWrite(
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
  const p = unseal<LabelProposal>(encrypted, user + ":proposal");
  const [owner, repo] = p.repositoryFullName.split("/");
  const client = await db().connect();
  let sent = false;
  try {
    const lock = await client.query(
      "SELECT pg_try_advisory_lock(hashtext($1)) AS locked",
      [p.repositoryId],
    );
    if (!lock.rows[0].locked) throw Error("conflict");

    // Snapshot re-validation, scoped to this one label and this one issue — not
    // the whole repo's label catalog — so unrelated concurrent board activity
    // never spuriously invalidates this proposal.
    const repoLabels: GithubLabel[] = await githubRest(
      user,
      `/repos/${owner}/${repo}/labels?per_page=100`,
    );
    const issueLabels: GithubLabel[] = await githubRest(
      user,
      `/repos/${owner}/${repo}/issues/${p.issueNumber}/labels?per_page=100`,
    );
    if (p.label.mode === "reuse") {
      const stillExists = repoLabels.some(
        (l) => l.name.toLowerCase() === p.label.name.toLowerCase(),
      );
      if (!stillExists) throw Error("conflict");
    } else if (labelCatalogHash(repoLabels) !== p.snapshot.repoLabelCatalogHash) {
      const nowExists = repoLabels.some(
        (l) => l.name.toLowerCase() === p.label.name.toLowerCase(),
      );
      // A same-name label appearing since propose-time is treated as idempotent
      // reuse (someone/something else already created it); anything else that
      // changed in the catalog is a conflict requiring refreshed review.
      if (!nowExists) throw Error("conflict");
    }

    // Idempotency pre-check: if the label is already on the issue (this proposal
    // already executed, or something else added it), record success with no
    // further writes — the additive endpoint below is itself idempotent too, so
    // even a retry after an uncertain crash is always safe to re-send.
    const alreadyApplied = issueLabels.some(
      (l) => l.name.toLowerCase() === p.label.name.toLowerCase(),
    );
    if (!alreadyApplied) {
      if (p.label.mode === "create") {
        sent = true;
        try {
          await githubRest(user, `/repos/${owner}/${repo}/labels`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: p.label.name,
              color: p.label.color,
              description: p.label.description,
            }),
          });
        } catch (e) {
          // 422 "already_exists" (a race with another process) is success-equivalent.
          if (!(e instanceof ProviderError && e.status === 422)) throw e;
        }
      }
      sent = true;
      // Additive endpoint ONLY — never the replace-all PUT — so unrelated labels
      // already on the issue are never touched, regardless of what else changed.
      await githubRest(
        user,
        `/repos/${owner}/${repo}/issues/${p.issueNumber}/labels`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ labels: [p.label.name] }),
        },
      );
    }
    await client.query(
      "UPDATE write_proposals SET status='succeeded',result=$3 WHERE id=$1 AND user_id=$2",
      [id, user, JSON.stringify({ label: p.label.name, noop: alreadyApplied })],
    );
    await audit(user, "github.label.succeeded", {
      proposalId: id,
      repositoryFullName: p.repositoryFullName,
      issueNumber: p.issueNumber,
      label: p.label.name,
    });
    return { status: "succeeded", label: p.label.name };
  } catch (error) {
    await client.query(
      "UPDATE write_proposals SET status=$3 WHERE id=$1 AND user_id=$2",
      [id, user, sent ? "uncertain" : "conflict"],
    );
    await audit(user, "github.label.stopped", {
      proposalId: id,
      status: sent ? "uncertain" : "conflict",
    });
    throw Error(
      sent
        ? "write_uncertain"
        : error instanceof Error
          ? error.message
          : "conflict",
    );
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtext($1))", [
      p.repositoryId,
    ]);
    client.release();
  }
}

type StoryCreateProposal = {
  kind: "github.story.create";
  repositoryFullName: string;
  title: string;
  body: string;
  labels: string[];
  rationale: string;
  link: { linkedType: "request" | "feature" | "project"; linkedId: string } | null;
};

const LINK_TABLE: Record<"request" | "feature" | "project", string> = {
  request: "backlog_requests",
  feature: "roadmap_features",
  project: "projects",
};

// Generated GitHub stories stay drafts until approved to post (PRD action W1):
// this only ever queues a sealed write_proposals row, identical in shape to the
// label-apply/story-link proposals above — the real GitHub issue is created only
// once executeGithubStoryCreate runs, which happens only after PM approval.
export async function prepareGithubStoryCreate(user: string, body: unknown) {
  const input = GithubStoryCreateInput.parse(body);
  if (input.link) {
    // Verified here, not merely at approval time, so a proposal is never even
    // queued against a record that doesn't exist or is already
    // archived/deleted/merged-away — re-checked again at approval below since
    // the record's state can still change in between.
    const { rows } = await db().query(
      `SELECT id FROM ${LINK_TABLE[input.link.linkedType]}
       WHERE id=$1 AND archived_at IS NULL AND deleted_at IS NULL AND merged_into_id IS NULL`,
      [input.link.linkedId],
    );
    if (!rows.length) throw Error("not_found");
  }
  const proposal: StoryCreateProposal = {
    kind: "github.story.create",
    repositoryFullName: input.repositoryFullName,
    title: input.title,
    body: input.body,
    labels: input.labels,
    rationale: input.rationale,
    link: input.link,
  };
  const id = randomUUID();
  const hash = digest(JSON.stringify(proposal));
  await db().query(
    "INSERT INTO write_proposals(id,user_id,encrypted_payload,payload_hash) VALUES($1,$2,$3,$4)",
    [id, user, seal(proposal, user + ":proposal"), hash],
  );
  await audit(user, "github.story.proposed", {
    proposalId: id,
    repositoryFullName: input.repositoryFullName,
    title: input.title,
  });
  return { id, hash, proposal, expiresInMinutes: 15 };
}

export async function executeGithubStoryCreate(
  user: string,
  id: string,
  hash: string,
  approved: boolean,
) {
  if (approved !== true) throw Error("approval_required");
  // claimProposal's atomic pending->executing transition is this flow's only
  // double-execution guard: there is no pre-creation external id to probe for
  // idempotency the way label-apply checks "is the label already on the issue"
  // before writing. A crash between sending the POST and recording the result
  // leaves the proposal stuck at 'executing' (not a silently retriable
  // 'pending') rather than risking a second, duplicate GitHub issue.
  const encrypted = await claimProposal(
    (sql, values) => db().query(sql, values),
    user,
    id,
    hash,
    approved,
  );
  const p = unseal<StoryCreateProposal>(encrypted, user + ":proposal");
  const [owner, repo] = p.repositoryFullName.split("/");
  let sent = false;
  try {
    if (p.link) {
      const target = await db().query(
        `SELECT id FROM ${LINK_TABLE[p.link.linkedType]}
         WHERE id=$1 AND archived_at IS NULL AND deleted_at IS NULL AND merged_into_id IS NULL`,
        [p.link.linkedId],
      );
      if (!target.rows.length) throw Error("conflict");
    }
    sent = true;
    const issue = await githubRest(user, `/repos/${owner}/${repo}/issues`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: p.title,
        body: p.body,
        labels: p.labels.length ? p.labels : undefined,
      }),
    });
    // GitHub facts land 'shared' immediately, same as a read-back fetched issue
    // (PRD: displaying GitHub status/facts is Immediate) — only the act of
    // *creating* the issue, and the optional link below, were approval-gated.
    const { rows: inserted } = await db().query(
      `INSERT INTO source_records(owner_user_id,provider,external_id,title,excerpt,url,occurred_at,visibility,shared_by,shared_at)
       VALUES($1,'github',$2,$3,$4,$5,now(),'shared',$1,now())
       ON CONFLICT(owner_user_id,provider,external_id) DO UPDATE SET
         title=EXCLUDED.title, excerpt=EXCLUDED.excerpt, url=EXCLUDED.url, visibility='shared'
       RETURNING id`,
      [
        user,
        "issue:" + issue.node_id,
        issue.title,
        JSON.stringify({ state: issue.state, labels: p.labels }),
        issue.html_url,
      ],
    );
    const sourceRecordId = inserted[0].id;
    if (p.link) {
      await db().query(
        "INSERT INTO github_story_links(source_record_id,linked_type,linked_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
        [sourceRecordId, p.link.linkedType, p.link.linkedId],
      );
    }
    await db().query(
      "UPDATE write_proposals SET status='succeeded',result=$3 WHERE id=$1 AND user_id=$2",
      [id, user, JSON.stringify({ issueNumber: issue.number, url: issue.html_url, sourceRecordId })],
    );
    await audit(user, "github.story.succeeded", {
      proposalId: id,
      repositoryFullName: p.repositoryFullName,
      issueNumber: issue.number,
      url: issue.html_url,
    });
    return { status: "succeeded", issueNumber: issue.number, url: issue.html_url };
  } catch (error) {
    await db().query(
      "UPDATE write_proposals SET status=$3 WHERE id=$1 AND user_id=$2",
      [id, user, sent ? "uncertain" : "conflict"],
    );
    await audit(user, "github.story.stopped", {
      proposalId: id,
      status: sent ? "uncertain" : "conflict",
    });
    throw Error(
      sent
        ? "write_uncertain"
        : error instanceof Error
          ? error.message
          : "conflict",
    );
  }
}
