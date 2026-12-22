import "server-only";
import { saveWorkspace } from "./persistence.ts";
import { NextResponse } from "next/server";
import { z } from "zod";
import { Provider, Mapping } from "../lib/integration-types.ts";
import { requireUser, sameOrigin } from "./auth.ts";
import { db, audit, rateLimit } from "./db.ts";
import { origin, providerApproved } from "./config.ts";
import { safeError } from "./http.ts";
import {
  startOAuth,
  finishOAuth,
  disconnect,
  permissions,
} from "./connectors/oauth.ts";
import { notionTasks, discover, schema } from "./connectors/notion.ts";
import { validateMapping } from "./connectors/notion-model.ts";
import { readSources } from "./connectors/readonly.ts";
import {
  prepareWrite,
  executeWrite,
  initializeOrder,
} from "./notion-writes.ts";
import { checkFeatures } from "./feature-check.ts";
import { generate } from "./generation.ts";
import { publishFeature } from "./publish.ts";
import {
  createProposal,
  approveProposal,
  dismissProposal,
  batchApprove,
  listProposals,
  listWorkspaceProjects,
  listWorkspaceRecords,
  getWorkspaceRecord,
} from "./approval-engine.ts";
import { ownWorkspaceId, requireMember } from "./workspace-auth.ts";
import {
  runGithubFetch,
  listGithubProjects,
  saveStatusMapping,
} from "./connectors/github.ts";
import {
  prepareGithubLabelWrite,
  executeGithubLabelWrite,
  prepareGithubStoryCreate,
  executeGithubStoryCreate,
} from "./github-writes.ts";
import {
  unmatchedGithubStories,
  candidatesForSourceRecord,
  proposeGithubStoryLink,
  executeGithubStoryLink,
} from "./github-links.ts";
import {
  listSpaces,
  listFolders,
  listFolderlessLists,
  listFields,
  listStatuses,
  saveDraftImportConfig,
  approveAndRunImport,
  listImportConfigs,
} from "./connectors/clickup-import.ts";
import {
  runTransitionalSync,
  listConflicts,
  resolveConflict,
} from "./clickup-sync.ts";
import { sendMessage, listConversations, getConversation } from "./chat.ts";
import { saveEstimate } from "./estimates.ts";
import { saveView, listSavedViews, removeSavedView } from "./saved-views.ts";
import { fetchAllForUser } from "./fetch-all.ts";
import {
  listMembers,
  listInvites,
  createInvite,
  revokeInvite,
  updateMemberRole,
  removeMember,
} from "./workspace-members.ts";
import {
  submitManualTranscript,
  listOwnSources,
  shareSourceRecord,
  unshareSourceRecord,
} from "./transcripts.ts";
import {
  ensureDefaultTeams,
  listTeams,
  createMeetingType,
  listMeetingTypes,
  getOrCreateMeeting,
  setMeetingDate,
  listResolvedItems,
  addItem,
  removeItem,
  reorderItems,
  listSuggestions,
  acceptSuggestion,
  dismissSuggestion,
  markAsPresented,
  amendPresentedMeeting,
  getCurrentSnapshot,
  getMeetingHistory,
} from "./alignments.ts";
import { unseal } from "./crypto.ts";
export async function handle(req: Request, path: string[]) {
  const requestId = crypto.randomUUID();
  let userId = "";
  try {
    const user = await requireUser();
    userId = user.id;
    const key = path.join("/");
    const url = new URL(req.url);
    if (req.method !== "GET") sameOrigin(req);
    await rateLimit(user.id, key, ["generate", "feature-check"].includes(key) ? 3 : 60);
    let body: any = {};
    if (req.method === "POST" || req.method === "PUT") {
      const text = await req.text();
      if (text.length > 1500000) throw Error("invalid_request");
      body = text ? JSON.parse(text) : {};
    }
    let result: any;
    if (req.method === "GET" && key === "state") {
      const { rows } = await db().query(
        "SELECT data,version FROM workspace_state WHERE user_id=$1",
        [user.id],
      );
      result = rows[0] || { data: null, version: 0 };
    } else if (req.method === "PUT" && key === "state") {
      const s = body.data;
      if (
        s?.schema !== 1 ||
        !Array.isArray(s.features) ||
        !Array.isArray(s.documents) ||
        !Array.isArray(s.requests) ||
        !Array.isArray(s.activity) ||
        !Array.isArray(s.todos) ||
        s.todos.length ||
        !Number.isInteger(body.version)
      )
        throw Error("invalid_request");
      // Only Product OS documents/features persist here. Notion tasks never enter this table.
      const safe = { ...s, todos: [], taskOrder: undefined };
      result = await saveWorkspace(
        (sql, values) => db().query(sql, values),
        user.id,
        safe,
        body.version,
      );
      await audit(user.id, "workspace.saved", { version: result.version });
    } else if (req.method === "GET" && key === "connections") {
      const { rows } = await db().query(
        "SELECT provider,status,last_sync,last_error,settings FROM connections WHERE user_id=$1",
        [user.id],
      );
      result = Provider.options.map((p) => ({
        provider: p,
        status: "disconnected",
        ...rows.find((r) => r.provider === p),
        approved: providerApproved(p),
        permissions: permissions[p],
      }));
    } else if (req.method === "POST" && path[0] === "connect") {
      const p = Provider.parse(path[1]);
      if (body.approved !== true) throw Error("approval_required");
      result = { url: await startOAuth(user.id, p) };
    } else if (req.method === "GET" && path[0] === "oauth") {
      const p = Provider.parse(path[1]);
      await finishOAuth(user.id, p, url);
      return NextResponse.redirect(origin() + "/#Integrations");
    } else if (req.method === "POST" && path[0] === "disconnect") {
      const p = Provider.parse(path[1]);
      if (body.approved !== true) throw Error("approval_required");
      result = await disconnect(user.id, p);
    } else if (req.method === "POST" && path[0] === "settings") {
      const p = Provider.parse(path[1]);
      if (p === "github") throw Error("github_uses_dedicated_endpoints");
      if (p === "notion") {
        const map = Mapping.parse(body.mapping);
        validateMapping(map, await schema(user.id, map.dataSourceId));
        await db().query(
          "UPDATE connections SET settings=jsonb_set(settings,'{mapping}',$3::jsonb) WHERE user_id=$1 AND provider=$2",
          [user.id, p, JSON.stringify(map)],
        );
      } else {
        const settings = z
          .object({
            query: z.string().max(500).optional(),
            includeTeamContext: z.boolean().optional(),
            teamId: z.string().regex(/^\d+$/).optional(),
            assigneeId: z.string().regex(/^\d+$/).optional(),
            lookbackDays: z.number().int().min(1).max(30).optional(),
          })
          .strict()
          .parse(body);
        await db().query(
          "UPDATE connections SET settings=$3 WHERE user_id=$1 AND provider=$2",
          [user.id, p, JSON.stringify(settings)],
        );
      }
      await audit(user.id, "connection.mapping.updated", { provider: p });
      result = { saved: true };
    } else if (req.method === "GET" && key === "notion/discover") {
      result = await discover(user.id);
    } else if (req.method === "GET" && key === "notion/schema") {
      result = await schema(
        user.id,
        z.string().uuid().parse(url.searchParams.get("id")),
      );
    } else if (req.method === "GET" && key === "tasks") {
      const { tasks, map, definition } = await notionTasks(user.id);
      result = {
        tasks,
        mapping: map,
        schema: definition,
        syncedAt: new Date().toISOString(),
      };
    } else if (req.method === "POST" && path[0] === "sync") {
      const p = Provider.parse(path[1]);
      if (p === "github") throw Error("github_uses_dedicated_endpoints");
      result =
        p === "notion"
          ? await notionTasks(user.id)
          : (await readSources(user.id, p)).coverage;
    } else if (req.method === "POST" && key === "github/fetch") {
      const input = z
        .object({
          triggeredBy: z
            .enum(["scheduled", "manual_all", "manual_source"])
            .default("manual_source"),
        })
        .strict()
        .parse(body);
      result = await runGithubFetch(user.id, input.triggeredBy);
    } else if (req.method === "GET" && key === "github/projects") {
      result = await listGithubProjects();
    } else if (req.method === "POST" && key === "github/mapping") {
      const input = z
        .object({
          projectNodeId: z.string().min(1),
          mapping: z.record(z.string(), z.string()),
        })
        .strict()
        .parse(body);
      await saveStatusMapping(input.projectNodeId, input.mapping);
      await audit(user.id, "github.mapping.updated", {
        projectNodeId: input.projectNodeId,
      });
      result = { saved: true };
    } else if (req.method === "POST" && key === "github/labels/propose") {
      result = await prepareGithubLabelWrite(user.id, body);
    } else if (req.method === "POST" && key === "github/labels/approve") {
      const input = z
        .object({
          id: z.string().uuid(),
          hash: z.string().length(64),
          approved: z.literal(true),
        })
        .strict()
        .parse(body);
      result = await executeGithubLabelWrite(
        user.id,
        input.id,
        input.hash,
        input.approved,
      );
    } else if (req.method === "POST" && key === "github/story/propose") {
      result = await prepareGithubStoryCreate(user.id, body);
    } else if (req.method === "POST" && key === "github/story/approve") {
      const input = z
        .object({
          id: z.string().uuid(),
          hash: z.string().length(64),
          approved: z.literal(true),
        })
        .strict()
        .parse(body);
      result = await executeGithubStoryCreate(
        user.id,
        input.id,
        input.hash,
        input.approved,
      );
    } else if (req.method === "GET" && key === "github/unmatched") {
      result = await unmatchedGithubStories();
    } else if (req.method === "GET" && key === "github/links/candidates") {
      result = await candidatesForSourceRecord(
        z.string().uuid().parse(url.searchParams.get("workspaceId")),
        z.string().uuid().parse(url.searchParams.get("sourceRecordId")),
      );
    } else if (req.method === "POST" && key === "github/links/propose") {
      result = await proposeGithubStoryLink(user.id, body);
    } else if (req.method === "POST" && key === "github/links/approve") {
      const input = z
        .object({
          id: z.string().uuid(),
          hash: z.string().length(64),
          approved: z.literal(true),
        })
        .strict()
        .parse(body);
      result = await executeGithubStoryLink(
        user.id,
        input.id,
        input.hash,
        input.approved,
      );
    } else if (req.method === "GET" && key === "clickup/discover/spaces") {
      result = await listSpaces(
        user.id,
        z.string().min(1).parse(url.searchParams.get("teamId")),
      );
    } else if (req.method === "GET" && key === "clickup/discover/folders") {
      result = await listFolders(
        user.id,
        z.string().min(1).parse(url.searchParams.get("spaceId")),
      );
    } else if (req.method === "GET" && key === "clickup/discover/lists") {
      result = await listFolderlessLists(
        user.id,
        z.string().min(1).parse(url.searchParams.get("spaceId")),
      );
    } else if (req.method === "GET" && key === "clickup/discover/fields") {
      result = await listFields(
        user.id,
        z.string().min(1).parse(url.searchParams.get("listId")),
      );
    } else if (req.method === "GET" && key === "clickup/discover/statuses") {
      result = await listStatuses(
        user.id,
        z.string().min(1).parse(url.searchParams.get("listId")),
      );
    } else if (req.method === "POST" && key === "clickup/import-configs") {
      result = await saveDraftImportConfig(user.id, body);
    } else if (req.method === "GET" && key === "clickup/import-configs") {
      result = await listImportConfigs(
        z.string().uuid().parse(url.searchParams.get("workspaceId")),
      );
    } else if (req.method === "POST" && key === "clickup/import-configs/approve") {
      const input = z
        .object({ configId: z.string().uuid() })
        .strict()
        .parse(body);
      result = await approveAndRunImport(user.id, input.configId);
    } else if (req.method === "POST" && key === "clickup/sync") {
      const input = z
        .object({ configId: z.string().uuid() })
        .strict()
        .parse(body);
      result = await runTransitionalSync(user.id, input.configId);
    } else if (req.method === "GET" && key === "clickup/conflicts") {
      result = await listConflicts(
        z.string().uuid().parse(url.searchParams.get("workspaceId")),
        z.string().uuid().parse(url.searchParams.get("configId")),
      );
    } else if (req.method === "POST" && key === "clickup/conflicts/resolve") {
      const input = z
        .object({
          conflictId: z.string().uuid(),
          resolution: z.enum(["keep_app", "accept_clickup"]),
        })
        .strict()
        .parse(body);
      result = await resolveConflict(user.id, input.conflictId, input.resolution);
    } else if (req.method === "GET" && key === "alignments/teams") {
      const workspaceId = z.string().uuid().parse(url.searchParams.get("workspaceId"));
      await ensureDefaultTeams(workspaceId);
      result = await listTeams(workspaceId);
    } else if (req.method === "POST" && key === "alignments/meeting-types") {
      result = await createMeetingType(user.id, body);
    } else if (req.method === "GET" && key === "alignments/meeting-types") {
      result = await listMeetingTypes(
        z.string().uuid().parse(url.searchParams.get("workspaceId")),
      );
    } else if (req.method === "POST" && key === "alignments/meetings") {
      result = await getOrCreateMeeting(user.id, body);
    } else if (req.method === "POST" && key === "alignments/meetings/date") {
      result = await setMeetingDate(user.id, body);
    } else if (req.method === "GET" && key === "alignments/items") {
      result = await listResolvedItems(
        z.string().uuid().parse(url.searchParams.get("meetingId")),
      );
    } else if (req.method === "POST" && key === "alignments/items") {
      result = await addItem(user.id, body);
    } else if (req.method === "POST" && key === "alignments/items/remove") {
      result = await removeItem(user.id, body);
    } else if (req.method === "POST" && key === "alignments/items/reorder") {
      result = await reorderItems(user.id, body);
    } else if (req.method === "GET" && key === "alignments/suggestions") {
      result = await listSuggestions(
        z.string().uuid().parse(url.searchParams.get("meetingId")),
      );
    } else if (req.method === "POST" && key === "alignments/suggestions/accept") {
      result = await acceptSuggestion(user.id, body);
    } else if (req.method === "POST" && key === "alignments/suggestions/dismiss") {
      result = await dismissSuggestion(user.id, body);
    } else if (req.method === "POST" && key === "alignments/present") {
      result = await markAsPresented(user.id, body);
    } else if (req.method === "POST" && key === "alignments/amend") {
      result = await amendPresentedMeeting(user.id, body);
    } else if (req.method === "GET" && key === "alignments/snapshot") {
      result = await getCurrentSnapshot(
        z.string().uuid().parse(url.searchParams.get("meetingId")),
      );
    } else if (req.method === "GET" && key === "alignments/history") {
      result = await getMeetingHistory(
        z.string().uuid().parse(url.searchParams.get("meetingId")),
      );
    } else if (req.method === "POST" && key === "transcripts") {
      result = await submitManualTranscript(user.id, body);
    } else if (req.method === "GET" && key === "sources") {
      result = await listOwnSources(
        user.id,
        url.searchParams.get("provider") || undefined,
      );
    } else if (req.method === "POST" && key === "sources/share") {
      result = await shareSourceRecord(user.id, body);
    } else if (req.method === "POST" && key === "sources/unshare") {
      result = await unshareSourceRecord(user.id, body);
    } else if (req.method === "POST" && key === "chat") {
      result = await sendMessage(user.id, body);
    } else if (req.method === "GET" && key === "chat/conversations") {
      result = await listConversations(user.id);
    } else if (req.method === "GET" && key === "chat/messages") {
      result = await getConversation(
        user.id,
        z.string().uuid().parse(url.searchParams.get("conversationId")),
      );
    } else if (req.method === "POST" && key === "estimates") {
      result = await saveEstimate(user.id, body);
    } else if (req.method === "POST" && key === "fetch-all") {
      const input = z.object({ workspaceId: z.string().uuid() }).strict().parse(body);
      result = await fetchAllForUser(user.id, input.workspaceId, "manual_all");
    } else if (req.method === "GET" && key === "workspace/members") {
      result = await listMembers(
        user.id,
        z.string().uuid().parse(url.searchParams.get("workspaceId")),
      );
    } else if (req.method === "GET" && key === "workspace/invites") {
      result = await listInvites(
        user.id,
        z.string().uuid().parse(url.searchParams.get("workspaceId")),
      );
    } else if (req.method === "POST" && key === "workspace/invites") {
      result = await createInvite(user.id, body);
    } else if (req.method === "POST" && key === "workspace/invites/revoke") {
      result = await revokeInvite(user.id, body);
    } else if (req.method === "POST" && key === "workspace/members/role") {
      result = await updateMemberRole(user.id, body);
    } else if (req.method === "POST" && key === "workspace/members/remove") {
      result = await removeMember(user.id, body);
    } else if (req.method === "POST" && key === "proposals") {
      result = await prepareWrite(user.id, body);
    } else if (req.method === "POST" && key === "initialize-order") {
      result = await initializeOrder(user.id);
    } else if (req.method === "POST" && key === "approve") {
      const input = z
        .object({
          id: z.string().uuid(),
          hash: z.string().length(64),
          approved: z.literal(true),
        })
        .strict()
        .parse(body);
      result = await executeWrite(
        user.id,
        input.id,
        input.hash,
        input.approved,
      );
    } else if (req.method === "POST" && key === "feature-check") {
      result = await checkFeatures(user.id);
    } else if (req.method === "POST" && key === "generate") {
      result = await generate(user.id);
    } else if (req.method === "POST" && key === "publish-feature") {
      result = await publishFeature(user.id, body);
    } else if (req.method === "GET" && key === "workspace") {
      const workspaceId = await ownWorkspaceId(user.id);
      const member = await requireMember(user.id, workspaceId);
      result = { workspaceId, role: member.role };
    } else if (req.method === "POST" && key === "workspace-proposals") {
      result = await createProposal(user.id, body);
    } else if (req.method === "GET" && key === "workspace/projects") {
      result = await listWorkspaceProjects(
        user.id,
        z.string().uuid().parse(url.searchParams.get("workspaceId")),
      );
    } else if (req.method === "GET" && key === "workspace/records") {
      result = await listWorkspaceRecords(
        user.id,
        z.string().uuid().parse(url.searchParams.get("workspaceId")),
        z
          .enum(["backlog_requests", "roadmap_features", "projects", "project_tasks"])
          .parse(url.searchParams.get("entityTable")),
      );
    } else if (req.method === "GET" && key === "workspace/record") {
      result = await getWorkspaceRecord(
        user.id,
        z.string().uuid().parse(url.searchParams.get("workspaceId")),
        z
          .enum(["backlog_requests", "roadmap_features", "projects", "project_tasks"])
          .parse(url.searchParams.get("entityTable")),
        z.string().uuid().parse(url.searchParams.get("id")),
      );
    } else if (req.method === "GET" && key === "workspace/saved-views") {
      result = await listSavedViews(
        user.id,
        z.string().uuid().parse(url.searchParams.get("workspaceId")),
        String(url.searchParams.get("page")),
      );
    } else if (req.method === "POST" && key === "workspace/saved-views") {
      result = await saveView(user.id, body);
    } else if (req.method === "POST" && key === "workspace/saved-views/remove") {
      result = await removeSavedView(user.id, body);
    } else if (req.method === "GET" && key === "workspace-proposals") {
      result = await listProposals(
        user.id,
        z.string().uuid().parse(url.searchParams.get("workspaceId")),
        url.searchParams.get("status") || undefined,
      );
    } else if (req.method === "POST" && key === "workspace-proposals/approve") {
      result = await approveProposal(user.id, body);
    } else if (req.method === "POST" && key === "workspace-proposals/dismiss") {
      result = await dismissProposal(user.id, body);
    } else if (
      req.method === "POST" &&
      key === "workspace-proposals/batch-approve"
    ) {
      result = await batchApprove(user.id, body);
    } else if (req.method === "GET" && key === "suggestions") {
      const { rows } = await db().query(
        "SELECT id,encrypted_payload,status FROM suggestions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 500",
        [user.id],
      );
      result = rows.map((r) => ({
        id: r.id,
        status: r.status,
        ...unseal<object>(r.encrypted_payload, user.id + ":suggestion"),
      }));
    } else if (req.method === "POST" && key === "dismiss") {
      const id = z.string().uuid().parse(body.id);
      await db().query(
        "UPDATE suggestions SET status='dismissed' WHERE user_id=$1 AND id=$2 AND status='suggested'",
        [user.id, id],
      );
      await audit(user.id, "suggestion.dismissed", { suggestionId: id });
      result = { dismissed: true };
    } else if (req.method === "GET" && key === "health") {
      await db().query("SELECT 1");
      result = { database: "available", requestId };
    } else
      return NextResponse.json(
        { error: "not_found", requestId },
        { status: 404 },
      );
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store", "X-Request-ID": requestId },
    });
  } catch (error) {
    const message =
      error instanceof z.ZodError ? "invalid_request" : safeError(error);
    // Intentionally log only a bounded error code and correlation ID, never provider bodies.
    console.error(
      JSON.stringify({ event: "request_failed", requestId, error: message }),
    );
    if (userId)
      await audit(userId, "request.failed", {
        requestId,
        error: message,
      }).catch(() => {});
    return NextResponse.json(
      { error: message, requestId },
      {
        status:
          message === "unauthorized"
            ? 401
            : message === "forbidden"
              ? 403
              : message === "conflict" ||
                  message === "source_changed" ||
                  message === "stale_target" ||
                  message === "dependency_not_ready"
                ? 409
                : message === "rate_limited"
                  ? 429
                  : message === "not_found"
                    ? 404
                    : 400,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
