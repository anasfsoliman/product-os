import { z } from "zod";

// Draft-until-approved GitHub issue/story creation (PRD action W1: "Create GitHub
// story", mode approval in lib/action-registry.ts). This is an external-provider
// write, not a change to one of the 4 shared entity tables, so it goes through the
// same write_proposals sealed-payload + claimProposal pattern as
// server/github-writes.ts's label-apply and server/github-links.ts's story-link
// proposals — never the generalized proposals/server/approval-engine.ts path.
// Kept in lib/ (no "server-only" tag) so the shape itself is directly unit-testable.
export const GithubStoryCreateInput = z
  .object({
    repositoryFullName: z.string().regex(/^[^/]+\/[^/]+$/),
    title: z.string().min(1).max(300),
    body: z.string().max(10000).default(""),
    labels: z.array(z.string().min(1).max(50)).max(20).default([]),
    rationale: z.string().min(1).max(1000),
    // Optionally link the newly created issue to an existing shared record in
    // the same step — re-verified against a real, active record at propose time
    // (server/github-writes.ts) rather than trusting the caller's claim.
    link: z
      .object({
        linkedType: z.enum(["request", "feature", "project"]),
        linkedId: z.string().uuid(),
      })
      .nullable()
      .default(null),
  })
  .strict();
export type GithubStoryCreateInput = z.infer<typeof GithubStoryCreateInput>;
