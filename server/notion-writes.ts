import "server-only";
import { applyMutation } from "./connectors/notion-mutations.ts";
import { claimProposal } from "./persistence.ts";
import { randomUUID } from "node:crypto";
import {
  ProposalInput,
  TaskPatch,
  type NotionTask,
} from "../lib/integration-types.ts";
import { db, audit } from "./db.ts";
import { digest, seal, unseal } from "./crypto.ts";
import { mapping, notion, notionTasks } from "./connectors/notion.ts";
import {
  assertParent,
  newRank,
  sameTitle,
  taskProperties,
} from "./connectors/notion-model.ts";
type Proposal = {
  kind: "create" | "update" | "reorder" | "initialize";
  dataSourceId: string;
  suggestionId?: string;
  pageId?: string;
  patch: Record<string, unknown>;
  before: NotionTask | null;
  snapshot: string;
  properties: Record<string, unknown>;
  batch?: { pageId: string; properties: Record<string, unknown> }[];
  mappingHash: string;
};
export const taskSnapshot = (tasks: NotionTask[]) =>
  digest(
    JSON.stringify(
      tasks
        .map((t) => [t.id, t.editedAt, t.order])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ),
  );
export async function prepareWrite(user: string, input: unknown) {
  const operation = ProposalInput.parse(input);
  const { tasks, map, definition } = await notionTasks(user);
  let before: NotionTask | null = null,
    patch: Record<string, unknown> = {},
    suggestionId: string | undefined;
  if (operation.kind === "create") {
    const { rows } = await db().query(
      "SELECT encrypted_payload,status FROM suggestions WHERE id=$1 AND user_id=$2",
      [operation.suggestionId, user],
    );
    if (rows[0]?.status !== "suggested") throw Error("invalid_request");
    const s = unseal<any>(rows[0].encrypted_payload, user + ":suggestion");
    patch = {
      title: s.title,
      status: map.initialStatus,
      ...(map.action ? { action: s.action } : {}),
      ...(map.priority ? { priority: s.priority } : {}),
      ...(s.due ? { due: s.due } : {}),
      ...(map.source && s.sources?.[0]?.url
        ? { source: s.sources[0].url }
        : {}),
      ...operation.patch,
    };
    if (!map.action) throw Error("mapping_required");
    if (tasks.some((t) => sameTitle(t.title, String(patch.title))))
      throw Error("duplicate_task");
    if (map.order) {
      if (tasks.some((t) => t.order === null))
        throw Error("order_initialization_required");
      patch.order = Math.max(0, ...tasks.map((t) => t.order || 0)) + 1024;
    }
    suggestionId = operation.suggestionId;
  } else {
    before = tasks.find((t) => t.id === operation.pageId) || null;
    if (!before) throw Error("forbidden");
    if (operation.kind === "reorder") {
      if (!map.order) throw Error("order_property_required");
      patch = { order: newRank(tasks, operation.pageId, operation.targetId) };
    } else {
      if (before.editedAt !== operation.expectedEditedAt)
        throw Error("source_changed");
      patch = operation.patch;
      if (
        patch.title &&
        tasks.some(
          (t) => t.id !== before!.id && sameTitle(t.title, String(patch.title)),
        )
      )
        throw Error("duplicate_task");
      suggestionId = operation.suggestionId;
      if (!Object.keys(patch).length) throw Error("invalid_request");
      if (suggestionId) {
        const { rows } = await db().query(
          "SELECT id FROM suggestions WHERE id=$1 AND user_id=$2 AND status='suggested'",
          [suggestionId, user],
        );
        if (!rows.length) throw Error("forbidden");
      }
    }
  }
  const proposal: Proposal = {
    kind: operation.kind,
    dataSourceId: map.dataSourceId,
    suggestionId,
    pageId: operation.kind === "create" ? undefined : operation.pageId,
    patch,
    before,
    snapshot: taskSnapshot(tasks),
    properties: taskProperties(patch, map, definition),
    mappingHash: digest(JSON.stringify(map)),
  };
  return storeProposal(user, proposal);
}
async function storeProposal(user: string, p: Proposal) {
  const id = randomUUID(),
    hash = digest(JSON.stringify(p));
  await db().query(
    "INSERT INTO write_proposals(id,user_id,encrypted_payload,payload_hash) VALUES($1,$2,$3,$4)",
    [id, user, seal(p, user + ":proposal"), hash],
  );
  await audit(user, "notion.write.proposed", {
    proposalId: id,
    kind: p.kind,
    pageId: p.pageId || null,
  });
  return {
    id,
    hash,
    kind: p.kind,
    before: p.before,
    changes: p.patch,
    batch: p.batch?.map((b) => ({
      pageId: b.pageId,
      properties: b.properties,
    })),
    expiresInMinutes: 15,
  };
}
export async function initializeOrder(user: string) {
  const { tasks, map, definition } = await notionTasks(user);
  if (!map.order) throw Error("order_property_required");
  if (tasks.length > 20) throw Error("order_batch_too_large");
  return storeProposal(user, {
    kind: "initialize",
    dataSourceId: map.dataSourceId,
    patch: {
      order: "Initialize explicit ordering in the current displayed order",
    },
    before: null,
    snapshot: taskSnapshot(tasks),
    properties: {},
    mappingHash: digest(JSON.stringify(map)),
    batch: tasks.map((t, i) => ({
      pageId: t.id,
      properties: taskProperties({ order: (i + 1) * 1024 }, map, definition),
    })),
  });
}
export async function executeWrite(
  user: string,
  id: string,
  hash: string,
  approved: boolean,
) {
  if (approved !== true) throw Error("approval_required");
  // Durable claim before network I/O: a timeout/crash cannot silently retry a write.
  const encrypted = await claimProposal(
    (sql, values) => db().query(sql, values),
    user,
    id,
    hash,
    approved,
  );
  const p = unseal<Proposal>(encrypted, user + ":proposal");
  const client = await db().connect();
  let sent = false;
  let result: any;
  try {
    const lock = await client.query(
      "SELECT pg_try_advisory_lock(hashtext($1)) AS locked",
      [p.dataSourceId],
    );
    if (!lock.rows[0].locked) throw Error("conflict");
    const unresolved = await client.query(
      "SELECT id FROM write_proposals WHERE user_id=$1 AND id<>$2 AND status IN ('uncertain','executing')",
      [user, id],
    );
    if (unresolved.rows.length) throw Error("write_uncertain");
    if (p.suggestionId) {
      const r = await client.query(
        "SELECT status FROM suggestions WHERE id=$1 AND user_id=$2",
        [p.suggestionId, user],
      );
      if (r.rows[0]?.status !== "suggested") throw Error("source_changed");
    }
    const { tasks, map } = await notionTasks(user);
    if (
      p.mappingHash !== digest(JSON.stringify(map)) ||
      p.snapshot !== taskSnapshot(tasks)
    )
      throw Error("conflict");
    if (
      p.kind === "create" &&
      tasks.some((t) => sameTitle(t.title, String(p.patch.title)))
    )
      throw Error("duplicate_task");
    await audit(user, "notion.write.approved", {
      proposalId: id,
      kind: p.kind,
    });
    result = await applyMutation(
      p,
      tasks,
      id,
      (path, body, method) => notion(user, path, body, method),
      () => {
        sent = true;
      },
    );
    await client.query(
      "UPDATE write_proposals SET status='succeeded',result=$3 WHERE id=$1 AND user_id=$2",
      [
        id,
        user,
        JSON.stringify({
          pageId: result.id || null,
          updated: result.updated || [],
        }),
      ],
    );
    if (p.suggestionId)
      await client.query(
        "UPDATE suggestions SET status='accepted',notion_page_id=$3 WHERE id=$1 AND user_id=$2",
        [p.suggestionId, user, result.id || p.pageId],
      );
    await audit(user, "notion.write.succeeded", {
      proposalId: id,
      pageId: result.id || null,
    });
    return { status: "succeeded", pageId: result.id };
  } catch (error) {
    await client.query(
      "UPDATE write_proposals SET status=$3 WHERE id=$1 AND user_id=$2",
      [id, user, sent ? "uncertain" : "conflict"],
    );
    await audit(user, "notion.write.stopped", {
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
      p.dataSourceId,
    ]);
    client.release();
  }
}
