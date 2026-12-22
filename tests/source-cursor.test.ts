import test from "node:test";
import assert from "node:assert/strict";
import { readContent } from "../server/connectors/source-reader.ts";

test("gmail: first-ever fetch (no checkpoint) applies the 60-day default lookback qualifier", async () => {
  const urls: string[] = [];
  await readContent(
    "gmail",
    { query: "label:inbox" },
    async (url) => {
      urls.push(url);
      return url.includes("?format=full")
        ? { id: "th", messages: [] }
        : { messages: [] };
    },
  );
  const decoded = decodeURIComponent(urls[0]);
  assert.ok(decoded.includes("label:inbox"));
  assert.ok(/after:\d{4}\/\d{2}\/\d{2}/.test(decoded), decoded);
});

test("gmail: a resumable pageToken takes priority over the date qualifier and is carried through", async () => {
  const urls: string[] = [];
  const result = await readContent(
    "gmail",
    { query: "label:inbox" },
    async (url) => {
      urls.push(url);
      if (url.includes("?format=full")) return { id: "th", messages: [] };
      return { messages: [], nextPageToken: "page2" };
    },
    { cursorDate: "2026-01-01T00:00:00.000Z", pageToken: "resume-from-here" },
  );
  const decoded = decodeURIComponent(urls[0]);
  assert.ok(decoded.includes("pageToken=resume-from-here"));
  assert.ok(!decoded.includes("after:"), decoded);
  // Still mid-walk (another nextPageToken came back): cursorDate is untouched,
  // and the new pageToken replaces the old one so the next run continues on.
  assert.equal(result.complete, false);
  assert.deepEqual(result.nextCheckpoint, {
    cursorDate: "2026-01-01T00:00:00.000Z",
    pageToken: "page2",
  });
});

test("gmail: cursor advances to the latest message date once a walk completes (no nextPageToken)", async () => {
  const result = await readContent(
    "gmail",
    { query: "label:inbox" },
    async (url) =>
      url.includes("?format=full")
        ? {
            id: "th",
            messages: [
              {
                id: "m",
                threadId: "th",
                internalDate: "1800000000000",
                payload: { mimeType: "text/plain", headers: [], body: { data: "" } },
              },
            ],
          }
        : { messages: [{ id: "m", threadId: "th" }] }, // no nextPageToken => walk complete
    { cursorDate: "2026-01-01T00:00:00.000Z", pageToken: null },
  );
  assert.equal(result.complete, true);
  assert.equal(result.nextCheckpoint?.pageToken, null);
  assert.equal(result.nextCheckpoint?.cursorDate, new Date(1800000000000).toISOString());
});

test("readai: first-ever fetch defaults to 60 days when lookbackDays is unset", async () => {
  let seenSince = 0;
  await readContent("readai", {}, async (url) => {
    seenSince = Number(new URL(url).searchParams.get("start_time_ms.gte"));
    return { has_more: false, data: [] };
  });
  const expected = Date.now() - 60 * 86400000;
  assert.ok(Math.abs(seenSince - expected) < 5000);
});

test("readai: a stricter lookbackDays setting still narrows the window below the 60-day default", async () => {
  let seenSince = 0;
  await readContent("readai", { lookbackDays: 7 }, async (url) => {
    seenSince = Number(new URL(url).searchParams.get("start_time_ms.gte"));
    return { has_more: false, data: [] };
  });
  const expected = Date.now() - 7 * 86400000;
  assert.ok(Math.abs(seenSince - expected) < 5000);
});

test("readai: cursor only advances on a complete (not has_more) run, and to the latest meeting seen", async () => {
  const partial = await readContent(
    "readai",
    {},
    async () => ({ has_more: true, data: [{ id: "a", start_time_ms: 1800000000000 }] }),
    { cursorDate: "2026-01-01T00:00:00.000Z", pageToken: null },
  );
  assert.equal(partial.nextCheckpoint?.cursorDate, "2026-01-01T00:00:00.000Z");

  const complete = await readContent(
    "readai",
    {},
    async () => ({ has_more: false, data: [{ id: "a", start_time_ms: 1800000000000 }] }),
    { cursorDate: "2026-01-01T00:00:00.000Z", pageToken: null },
  );
  assert.equal(complete.nextCheckpoint?.cursorDate, new Date(1800000000000).toISOString());
});
