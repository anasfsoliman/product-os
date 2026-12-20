import "server-only";
import { db } from "../db.ts";
import { token } from "./oauth.ts";
import { jsonFetch, safeError } from "../http.ts";
import { REQUEST_STATUS } from "../../lib/proposal-types.ts";

const GRAPHQL_URL = "https://api.github.com/graphql";
const REST_BASE = "https://api.github.com";

async function graphql(
  user: string,
  query: string,
  variables: Record<string, unknown>,
) {
  const access = await token(user, "github");
  const result = await jsonFetch(
    GRAPHQL_URL,
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + access,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, variables }),
    },
    "github",
  );
  if (result.errors?.length) throw Error("github_graphql_error");
  return result.data;
}

export async function githubRest(
  user: string,
  path: string,
  init: RequestInit = {},
) {
  const access = await token(user, "github");
  return jsonFetch(
    REST_BASE + path,
    {
      ...init,
      headers: {
        Authorization: "Bearer " + access,
        Accept: "application/vnd.github+json",
        ...(init.headers as Record<string, string> | undefined),
      },
    },
    "github",
  );
}

const PROJECT_STRUCTURE_QUERY = `
query($org: String!, $number: Int!) {
  organization(login: $org) {
    projectV2(number: $number) {
      id
      title
      closed
      fields(first: 50) {
        nodes {
          __typename
          ... on ProjectV2FieldCommon { id name }
          ... on ProjectV2SingleSelectField { id name options { id name color } }
        }
      }
    }
  }
}`;

// Re-run every fetch (never hardcoded): PMs can rename a status option in GitHub's
// UI, and this keeps status_options current while status_mapping (keyed by id,
// not name) survives that rename untouched.
export async function discoverProjectStructure(
  user: string,
  orgLogin: string,
  projectNumber: number,
) {
  const data = await graphql(user, PROJECT_STRUCTURE_QUERY, {
    org: orgLogin,
    number: projectNumber,
  });
  const project = data?.organization?.projectV2;
  if (!project) throw Error("not_found");
  const statusField = (project.fields?.nodes || []).find(
    (f: any) => f.__typename === "ProjectV2SingleSelectField" && f.name === "Status",
  );
  const statusOptions = statusField?.options || [];
  const { rows } = await db().query(
    `INSERT INTO github_projects(org_login,project_number,project_node_id,title,status_field_id,status_options,updated_at)
     VALUES($1,$2,$3,$4,$5,$6,now())
     ON CONFLICT(project_node_id) DO UPDATE SET
       title=EXCLUDED.title, status_field_id=EXCLUDED.status_field_id,
       status_options=EXCLUDED.status_options, updated_at=now()
     RETURNING id,status_mapping`,
    [
      orgLogin,
      projectNumber,
      project.id,
      project.title,
      statusField?.id ?? null,
      JSON.stringify(statusOptions),
    ],
  );
  return {
    id: rows[0].id,
    projectNodeId: project.id as string,
    title: project.title as string,
    statusOptions: statusOptions as { id: string; name: string; color: string }[],
    statusMapping: rows[0].status_mapping as Record<string, string>,
  };
}

const PROJECT_ITEMS_QUERY = `
query($org: String!, $number: Int!, $after: String) {
  organization(login: $org) {
    projectV2(number: $number) {
      items(first: 50, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          isArchived
          fieldValueByName(name: "Status") {
            ... on ProjectV2ItemFieldSingleSelectValue { optionId name }
          }
          content {
            __typename
            ... on DraftIssue { title body createdAt }
            ... on Issue {
              id number title state url createdAt updatedAt closedAt
              repository { id nameWithOwner }
              labels(first: 20) { totalCount nodes { id name color } }
              assignees(first: 10) { nodes { login } }
              comments(last: 20) { totalCount nodes { id author { login } body createdAt url } }
            }
            ... on PullRequest {
              id number title state url
              repository { id nameWithOwner }
            }
          }
        }
      }
    }
  }
}`;

type ProjectItem = {
  node: any;
  statusOptionId: string | null;
  statusName: string | null;
};

async function upsertDiscoveredRepo(
  repositoryId: string,
  nameWithOwner: string,
  projectNumber: number,
) {
  await db().query(
    `INSERT INTO github_discovered_repositories(repository_id,name_with_owner,first_seen_project_number)
     VALUES($1,$2,$3)
     ON CONFLICT(repository_id) DO UPDATE SET last_seen_at=now(), name_with_owner=EXCLUDED.name_with_owner`,
    [repositoryId, nameWithOwner, projectNumber],
  );
}

async function probeRepoAccess(user: string, nameWithOwner: string) {
  const [owner, repo] = nameWithOwner.split("/");
  try {
    await githubRest(user, `/repos/${owner}/${repo}/labels?per_page=1`);
    await db().query(
      "UPDATE github_discovered_repositories SET app_installed=true, last_probe_error=NULL WHERE name_with_owner=$1",
      [nameWithOwner],
    );
  } catch (e) {
    await db().query(
      "UPDATE github_discovered_repositories SET app_installed=false, last_probe_error=$2 WHERE name_with_owner=$1",
      [nameWithOwner, safeError(e)],
    );
  }
}

// GitHub facts (status/labels/assignees/comments/dates) are workspace-wide facts,
// not an individual's private evidence — unlike Gmail/ReadAI, these land as
// 'shared' immediately (PRD: "display GitHub statuses/changes" is Immediate, no
// approval and no per-user sharing gate).
async function upsertSourceRecord(
  user: string,
  externalId: string,
  title: string,
  excerpt: string,
  url: string | null,
  occurredAt: string | null,
) {
  await db().query(
    `INSERT INTO source_records(owner_user_id,provider,external_id,title,excerpt,url,occurred_at,visibility,shared_by,shared_at)
     VALUES($1,'github',$2,$3,$4,$5,$6,'shared',$1,now())
     ON CONFLICT(owner_user_id,provider,external_id) DO UPDATE SET
       title=EXCLUDED.title, excerpt=EXCLUDED.excerpt, url=EXCLUDED.url,
       occurred_at=EXCLUDED.occurred_at, visibility='shared'`,
    [user, externalId, title, excerpt, url, occurredAt],
  );
}

export type ProjectFetchResult = {
  itemCount: number;
  status: "completed" | "partial" | "failed";
  cursor: string | null;
  error?: string;
};

// Fetches one project's items from a given cursor (or the start), checkpointing
// progress into the caller's coverage record so a timeout/crash mid-walk resumes
// instead of restarting (there is no "updated since" filter on this API — a full
// walk is unavoidable per run, the cursor only matters for resuming one run).
export async function fetchProjectItems(
  user: string,
  orgLogin: string,
  projectNumber: number,
  startCursor: string | null,
  onProgress: (result: ProjectFetchResult) => Promise<void>,
): Promise<ProjectFetchResult> {
  let cursor = startCursor;
  let itemCount = 0;
  const seenRepos = new Set<string>();
  try {
    for (let page = 0; page < 200; page++) {
      const data = await graphql(user, PROJECT_ITEMS_QUERY, {
        org: orgLogin,
        number: projectNumber,
        after: cursor,
      });
      const items = data?.organization?.projectV2?.items;
      if (!items) throw Error("not_found");
      for (const node of items.nodes as any[]) {
        const content = node.content;
        if (!content) continue;
        const statusOptionId = node.fieldValueByName?.optionId ?? null;
        if (content.__typename === "DraftIssue") {
          await upsertSourceRecord(
            user,
            "draft:" + node.id,
            content.title,
            JSON.stringify({ body: content.body, statusOptionId }),
            null,
            content.createdAt,
          );
        } else if (content.__typename === "Issue" || content.__typename === "PullRequest") {
          await upsertDiscoveredRepo(
            content.repository.id,
            content.repository.nameWithOwner,
            projectNumber,
          );
          if (!seenRepos.has(content.repository.nameWithOwner)) {
            seenRepos.add(content.repository.nameWithOwner);
            await probeRepoAccess(user, content.repository.nameWithOwner);
          }
          const excerpt = JSON.stringify({
            state: content.state,
            statusOptionId,
            labels: (content.labels?.nodes || []).map((l: any) => l.name),
            assignees: (content.assignees?.nodes || []).map((a: any) => a.login),
            commentCount: content.comments?.totalCount ?? 0,
            commentsIncomplete: (content.comments?.totalCount ?? 0) > 20,
            comments: (content.comments?.nodes || []).map((c: any) => ({
              author: c.author?.login,
              body: c.body,
              createdAt: c.createdAt,
            })),
          });
          await upsertSourceRecord(
            user,
            "issue:" + content.id,
            content.title,
            excerpt,
            content.url,
            content.updatedAt || content.createdAt,
          );
        }
        itemCount++;
      }
      cursor = items.pageInfo.hasNextPage ? items.pageInfo.endCursor : null;
      await onProgress({ itemCount, status: "partial", cursor });
      if (!items.pageInfo.hasNextPage) break;
    }
    return { itemCount, status: "completed", cursor: null };
  } catch (e) {
    return {
      itemCount,
      status: "partial",
      cursor,
      error: safeError(e),
    };
  }
}

// Which org/boards to fetch is deployment-specific setup, never hardcoded.
function configuredBoards() {
  const orgLogin = process.env.GITHUB_ORG || "";
  const projectNumbers = (process.env.GITHUB_PROJECT_NUMBERS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number);
  if (!orgLogin || !projectNumbers.length) throw Error("configuration_missing");
  return { orgLogin, projectNumbers };
}

// One failed board (or project-level discovery error) never discards another
// board's already-fetched results — each project's coverage entry is independent,
// and the run's overall status is the worst of all of them.
export async function runGithubFetch(
  user: string,
  triggeredBy: "scheduled" | "manual_all" | "manual_source",
) {
  const { orgLogin, projectNumbers } = configuredBoards();
  const { rows: runRows } = await db().query(
    "INSERT INTO fetch_runs(user_id,provider,triggered_by,status) VALUES($1,'github',$2,'running') RETURNING id",
    [user, triggeredBy],
  );
  const runId = runRows[0].id;
  const { rows: lastRows } = await db().query(
    "SELECT coverage FROM fetch_runs WHERE user_id=$1 AND provider='github' AND id<>$2 ORDER BY started_at DESC LIMIT 1",
    [user, runId],
  );
  const lastCoverage: Record<string, any> = lastRows[0]?.coverage || {};
  const coverage: Record<string, any> = {};
  for (const projectNumber of projectNumbers) {
    const key = String(projectNumber);
    try {
      const structure = await discoverProjectStructure(user, orgLogin, projectNumber);
      const resumeCursor =
        lastCoverage[key]?.status === "partial" ? lastCoverage[key].cursor : null;
      const result = await fetchProjectItems(
        user,
        orgLogin,
        projectNumber,
        resumeCursor,
        async (progress) => {
          coverage[key] = { title: structure.title, ...progress };
          await db().query("UPDATE fetch_runs SET coverage=$2 WHERE id=$1", [
            runId,
            JSON.stringify(coverage),
          ]);
        },
      );
      coverage[key] = { title: structure.title, ...result };
    } catch (e) {
      coverage[key] = {
        title: key,
        status: "failed",
        itemCount: 0,
        cursor: null,
        error: safeError(e),
      };
    }
  }
  const statuses = Object.values(coverage).map((c: any) => c.status);
  const overallStatus = statuses.includes("failed")
    ? "failed"
    : statuses.includes("partial")
      ? "partial"
      : "succeeded";
  const totalItems = Object.values(coverage).reduce(
    (n: number, c: any) => n + (c.itemCount || 0),
    0,
  );
  await db().query(
    "UPDATE fetch_runs SET status=$2, items_fetched=$3, coverage=$4, finished_at=now() WHERE id=$1",
    [runId, overallStatus, totalItems, JSON.stringify(coverage)],
  );
  return { runId, status: overallStatus, coverage };
}

// PM-configurable status-mapping save: keyed by GitHub option id (survives a
// rename, unlike keying by name) and validated against that project's actual,
// currently-discovered options and the app's real lifecycle statuses — never a
// guessed default, and never an invented status string.
export async function saveStatusMapping(
  projectNodeId: string,
  mapping: Record<string, string>,
) {
  const { rows } = await db().query(
    "SELECT status_options FROM github_projects WHERE project_node_id=$1",
    [projectNodeId],
  );
  if (!rows.length) throw Error("not_found");
  const validOptionIds = new Set(
    (rows[0].status_options as { id: string }[]).map((o) => o.id),
  );
  for (const [optionId, status] of Object.entries(mapping)) {
    if (!validOptionIds.has(optionId)) throw Error("invalid_request");
    REQUEST_STATUS.parse(status);
  }
  await db().query(
    "UPDATE github_projects SET status_mapping=$2, updated_at=now() WHERE project_node_id=$1",
    [projectNodeId, JSON.stringify(mapping)],
  );
}

export async function listGithubProjects() {
  const { rows } = await db().query(
    "SELECT id,org_login,project_number,project_node_id,title,status_options,status_mapping,updated_at FROM github_projects ORDER BY project_number ASC",
  );
  return rows;
}
