import { createHash } from "node:crypto";

// Pure, no secrets/network — deliberately separate from server/github-writes.ts
// (which is "server-only") so this stays directly unit-testable, same reasoning
// as lib/anthropic-parsing.ts.
const digest = (s: string) => createHash("sha256").update(s).digest("hex");

export type GithubLabel = { id: number; name: string; color: string };

// Order-independent (sorted before hashing): unrelated concurrent label churn
// elsewhere on the repo/issue must not spuriously flip this hash.
export function labelCatalogHash(labels: GithubLabel[]) {
  return digest(
    JSON.stringify(
      labels.map((l) => [l.name, l.color]).sort((a, b) => a[0].localeCompare(b[0])),
    ),
  );
}
export function issueLabelsHash(labels: GithubLabel[]) {
  return digest(JSON.stringify(labels.map((l) => l.name).sort()));
}
