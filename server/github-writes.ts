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
