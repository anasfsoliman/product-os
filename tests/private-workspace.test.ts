import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { seal, unseal, secret } from "../server/crypto.ts";
import { allowedEmail, privateMode } from "../server/config.ts";
import {
  saveWorkspace,
  consumeFlow,
  claimProposal,
} from "../server/persistence.ts";
import {
  validateMapping,
  taskProperties,
  newRank,
  readTask,
  sortedTasks,
  assertParent,
  sameTitle,
  type Schema,
} from "../server/connectors/notion-model.ts";
import { validateSuggestion } from "../lib/suggestion-validation.ts";
import {
  ProposalInput,
  type Mapping,
  type NotionTask,
  type Suggestion,
} from "../lib/integration-types.ts";
const source = "00000000-0000-4000-8000-000000000001";
const map: Mapping = {
  dataSourceId: source,
  title: "t",
  status: "s",
  initialStatus: "Open",
  doneStatus: "Done",
  due: "d",
  order: "o",
  action: "a",
  priority: "p",
  priorities: { High: "Urgent", Medium: "Normal", Low: "Later" },
};
const schema: Schema = {
  id: source,
  properties: {
    Title: { id: "t", name: "Title", type: "title" },
    Status: {
      id: "s",
      name: "Status",
      type: "status",
      status: { options: [{ name: "Open" }, { name: "Done" }] },
    },
    Due: { id: "d", name: "Due", type: "date" },
    Order: { id: "o", name: "Order", type: "number" },
    Action: { id: "a", name: "Action", type: "rich_text" },
    Priority: {
      id: "p",
      name: "Priority",
      type: "select",
      select: {
        options: [{ name: "Urgent" }, { name: "Normal" }, { name: "Later" }],
      },
    },
  },
};
const task = (id: string, order: number | null): NotionTask => ({
  id,
  title: id,
  action: "",
  status: "Open",
  priority: "Normal",
  due: "",
  order,
  editedAt: "2026-11-04T00:00:00Z",
  url: "https://notion.so/" + id,
  completed: false,
});
test("token encryption is randomized and bound to user/provider; tampering fails", () => {
  process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  const data = { access_token: "sensitive" };
  const a = seal(data, "a:notion");
  assert.notEqual(a, seal(data, "a:notion"));
  assert.ok(!a.includes("sensitive"));
  assert.deepEqual(unseal(a, "a:notion"), data);
  assert.throws(() => unseal(a, "b:notion"));
  assert.throws(() => unseal(a.replace(/.$/, "!"), "a:notion"));
  assert.notEqual(secret(), secret());
});
test("signup is exact allowlist and Vercel cannot fall back to demo", () => {
  process.env.ALLOWED_EMAILS = " Owner@example.com ";
  assert.equal(allowedEmail("owner@example.com"), true);
  assert.equal(allowedEmail("other@example.com"), false);
  assert.equal(allowedEmail("owner@example.com.attacker.test"), false);
  const old = process.env.VERCEL;
  process.env.VERCEL = "1";
  assert.equal(privateMode(), true);
  if (old === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = old;
});
test("mapping validates existing types/options without inventing schema", () => {
  assert.deepEqual(validateMapping(map, schema), map);
  assert.throws(
    () => validateMapping({ ...map, due: "a" }, schema),
    /mapping_invalid/,
  );
  assert.throws(() =>
    validateMapping({ ...map, initialStatus: "Invented" }, schema),
  );
  assert.throws(() => taskProperties({ delete: true }, map, schema));
  assert.deepEqual(
    taskProperties({ status: "Done", priority: "High", due: "" }, map, schema),
    {
      s: { status: { name: "Done" } },
      p: { select: { name: "Urgent" } },
      d: { date: null },
    },
  );
});
test("Notion synchronization reads external completion and rank; moves preserve others", () => {
  const tasks = [task("a", 1024), task("b", 2048), task("c", 3072)];
  const rank = newRank(tasks, "c", "a");
  assert.deepEqual(
    sortedTasks(
      tasks.map((t) => (t.id === "c" ? { ...t, order: rank } : t)),
    ).map((t) => t.id),
    ["c", "a", "b"],
  );
  assert.equal(tasks[0].order, 1024);
  assert.equal(tasks[1].order, 2048);
  assert.throws(
    () => newRank([task("a", null), task("b", 20)], "a", "b"),
    /initialization/,
  );
  const page = {
    id: "x",
    parent: { data_source_id: source },
    properties: {
      Title: { id: "t", title: [{ plain_text: "External edit" }] },
      Status: { id: "s", status: { name: "Done" } },
      Order: { id: "o", number: 42 },
    },
    last_edited_time: "changed",
    url: "https://notion.so/x",
  };
  const read = readTask(page, map);
  assert.equal(read.completed, true);
  assert.equal(read.order, 42);
  assert.equal(read.title, "External edit");
  assertParent(page, source);
  assert.throws(() => assertParent({ ...page, archived: true }, source));
  assert.equal(sameTitle("  Review  Plan ", "review plan"), true);
});
test("updates require a known revision; AI cannot supply arbitrary links or deadlines", () => {
  assert.equal(
    ProposalInput.safeParse({
      kind: "update",
      pageId: source,
      patch: { title: "x" },
    }).success,
    false,
  );
  const s: Suggestion = {
    title: "Review",
    action: "Review plan",
    context: "Request",
    priority: "High",
    due: "",
    sourceIds: ["mail:1"],
    requester: "unknown",
    date: "invented",
    existingTaskId: null,
  };
  const evidence = [
    {
      id: "mail:1",
      provider: "gmail",
      title: "Plan",
      text: "Review by 2026-11-10",
      url: "https://mail.google.com/",
      requester: "Owner",
      date: "2026-11-04",
    },
  ];
  assert.equal(validateSuggestion(s, evidence, []).requester, "");
  assert.equal(validateSuggestion(s, evidence, []).date, "2026-11-04");
  assert.throws(() =>
    validateSuggestion({ ...s, due: "2026-11-11" }, evidence, []),
  );
  assert.throws(() =>
    validateSuggestion({ ...s, sourceIds: ["invented"] }, evidence, []),
  );
  assert.throws(() =>
    validateSuggestion({ ...s, existingTaskId: "other" }, evidence, []),
  );
  assert.equal(
    validateSuggestion({ ...s, due: "2026-11-10" }, evidence, []).due,
    "2026-11-10",
  );
});
test("PostgreSQL migration, user isolation, OAuth replay protection and approval claims", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      readFileSync(
        new URL("../db/migrations/001_private_workspace.sql", import.meta.url),
        "utf8",
      ),
    );
    const q = async (sql: string, values: any[]) => db.query<any>(sql, values);
    const a = (
      await q(
        "INSERT INTO app_users(subject,email) VALUES('a','a@test') RETURNING id",
        [],
      )
    ).rows[0].id;
    const b = (
      await q(
        "INSERT INTO app_users(subject,email) VALUES('b','b@test') RETURNING id",
        [],
      )
    ).rows[0].id;
    const data = { todos: [], features: [] };
    assert.equal((await saveWorkspace(q, a, data, 0)).version, 1);
    assert.equal((await saveWorkspace(q, a, data, 1)).version, 2);
    await assert.rejects(() => saveWorkspace(q, a, data, 1), /conflict/);
    await assert.rejects(() => saveWorkspace(q, b, data, 2), /conflict/);
    await assert.rejects(() =>
      saveWorkspace(q, b, { todos: [{ title: "Notion must own this" }] }, 0),
    );
    await q(
      "INSERT INTO oauth_flows VALUES('state','browser',$1,'notion','encrypted',now()+interval '10 minutes')",
      [a],
    );
    await assert.rejects(() => consumeFlow(q, "state", "wrong", "notion", a));
    await assert.rejects(() => consumeFlow(q, "state", "browser", "notion", b));
    await assert.rejects(() => consumeFlow(q, "state", "browser", "gmail", a));
    assert.equal(
      await consumeFlow(q, "state", "browser", "notion", a),
      "encrypted",
    );
    await assert.rejects(() => consumeFlow(q, "state", "browser", "notion", a));
    await q(
      "INSERT INTO oauth_flows VALUES('expired','browser',$1,'notion','encrypted',now()-interval '1 minute')",
      [a],
    );
    await assert.rejects(() =>
      consumeFlow(q, "expired", "browser", "notion", a),
    );
    const id = (
      await q(
        "INSERT INTO write_proposals(user_id,encrypted_payload,payload_hash) VALUES($1,'encrypted','hash') RETURNING id",
        [a],
      )
    ).rows[0].id;
    await assert.rejects(
      () => claimProposal(q, a, id, "hash", false),
      /approval_required/,
    );
    await assert.rejects(() => claimProposal(q, b, id, "hash", true));
    await assert.rejects(() => claimProposal(q, a, id, "tampered", true));
    assert.equal(await claimProposal(q, a, id, "hash", true), "encrypted");
    await assert.rejects(() => claimProposal(q, a, id, "hash", true));
    await q(
      "INSERT INTO suggestions(user_id,fingerprint,encrypted_payload,status) VALUES($1,'same','secret','dismissed')",
      [a],
    );
    await assert.rejects(() =>
      q(
        "INSERT INTO suggestions(user_id,fingerprint,encrypted_payload) VALUES($1,'same','secret')",
        [a],
      ),
    );
    await q(
      "INSERT INTO suggestions(user_id,fingerprint,encrypted_payload) VALUES($1,'same','secret')",
      [b],
    );
  } finally {
    await db.close();
  }
});

test("read-only source adapters disclose partial results and keep configured scope", async () => {
  const { readContent } = await import("../server/connectors/source-reader.ts");
  const urls: string[] = [];
  const gmail = await readContent(
    "gmail",
    { query: "newer_than:7d" },
    async (url) => {
      urls.push(url);
      return url.includes("?format=full")
        ? {
            id: "th",
            messages: [
              {
                id: "m",
                threadId: "th",
                internalDate: "1793750400000",
                payload: {
                  mimeType: "text/plain",
                  headers: [
                    { name: "Subject", value: "Review" },
                    { name: "From", value: "owner@test" },
                  ],
                  body: {
                    data: Buffer.from("Review plan").toString("base64url"),
                  },
                },
              },
            ],
          }
        : { messages: [{ id: "m", threadId: "th" }], nextPageToken: "next" };
    },
  );
  assert.equal(gmail.complete, false);
  assert.equal(gmail.items[0].text, "Review plan");
  assert.ok(urls[0].includes("newer_than%3A7d"));
  assert.ok(
    urls.every((u) =>
      u.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/"),
    ),
  );
  const click = await readContent(
    "clickup",
    { teamId: "123", assigneeId: "9" },
    async (url) => {
      urls.push(url);
      if (url.includes("/comment")) throw Error("unavailable");
      return {
        last_page: true,
        tasks: [
          {
            id: "c",
            name: "Assigned review",
            date_updated: "1793750400000",
            assignees: [{ id: 9 }],
          },
        ],
      };
    },
  );
  assert.equal(click.complete, false);
  assert.ok(click.items[0].text.includes("assignedToYou"));
  assert.ok(urls.some((u) => u.includes("assignees%5B%5D=9")));
  const meetings = await readContent(
    "readai",
    { lookbackDays: 7 },
    async (url) => {
      assert.ok(url.startsWith("https://api.read.ai/v1/meetings?"));
      return {
        has_more: true,
        data: [
          {
            id: "r",
            title: "Plan",
            start_time_ms: 1793750400000,
            summary: "Decision",
            action_items: ["Review"],
            transcript: { text: "Transcript" },
          },
        ],
      };
    },
  );
  assert.equal(meetings.complete, false);
  assert.ok(meetings.items[0].text.includes("Transcript"));
});
test("approved Notion mutations send minimal patches and stop before stale or foreign writes", async () => {
  const { applyMutation } =
    await import("../server/connectors/notion-mutations.ts");
  const t = task("page", 1024);
  const calls: any[] = [];
  let sending = false;
  const p = {
    kind: "update" as const,
    dataSourceId: source,
    pageId: "page",
    properties: { s: { status: { name: "Done" } } },
  };
  await applyMutation(
    p,
    [t],
    "approval",
    async (path, body, method) => {
      calls.push({ path, body, method });
      return body
        ? { id: "page" }
        : { parent: { data_source_id: source }, last_edited_time: t.editedAt };
    },
    () => {
      sending = true;
    },
  );
  assert.equal(sending, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].method, "PATCH");
  assert.deepEqual(calls[1].body, { properties: p.properties });
  sending = false;
  await assert.rejects(
    () =>
      applyMutation(
        p,
        [t],
        "approval",
        async () => ({
          parent: { data_source_id: source },
          last_edited_time: "external edit",
        }),
        () => {
          sending = true;
        },
      ),
    /conflict/,
  );
  assert.equal(sending, false);
  await assert.rejects(
    () =>
      applyMutation(
        p,
        [t],
        "approval",
        async () => ({
          parent: { data_source_id: "foreign" },
          last_edited_time: t.editedAt,
        }),
        () => {
          sending = true;
        },
      ),
    /forbidden/,
  );
  assert.equal(sending, false);
  await assert.rejects(
    () =>
      applyMutation(
        p,
        [t],
        "approval",
        async (_, body) => {
          if (body) throw Error("timeout");
          return {
            parent: { data_source_id: source },
            last_edited_time: t.editedAt,
          };
        },
        () => {
          sending = true;
        },
      ),
    /timeout/,
  );
  assert.equal(
    sending,
    true,
    "ambiguous network result is marked before sending",
  );
});
