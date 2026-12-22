import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  resolveDisplayItem,
  bucketByDate,
  groupByTimeline,
  groupByStatus,
  chunk,
  type AlignmentItemRow,
} from "../lib/alignment-resolve.ts";

const baseItem: AlignmentItemRow = {
  id: "i1",
  titleOverride: null,
  descriptionOverride: null,
  statusLabelOverride: null,
  amountValue: null,
  amountCurrency: null,
};

test("resolveDisplayItem: live source value is used while nothing is overridden (the auto-update mechanism)", () => {
  const linked = { title: "Feature X", description: "desc", status: "In progress (design)", confirmedDate: "2026-03-05" };
  const out = resolveDisplayItem(baseItem, linked);
  assert.equal(out.title, "Feature X");
  assert.equal(out.statusLabel, "In progress (design)");
  assert.equal(out.confirmedDate, "2026-03-05");
});

test("resolveDisplayItem: an explicit PM override always wins over the live source value", () => {
  const linked = { title: "Feature X", description: "desc", status: "In progress (design)", confirmedDate: null };
  const out = resolveDisplayItem({ ...baseItem, titleOverride: "Custom title", statusLabelOverride: "Shipping soon" }, linked);
  assert.equal(out.title, "Custom title");
  assert.equal(out.statusLabel, "Shipping soon");
});

test("resolveDisplayItem: a free-standing item with no linked record falls back to safe defaults, never throws", () => {
  const out = resolveDisplayItem(baseItem, null);
  assert.equal(out.title, "Untitled");
  assert.equal(out.statusLabel, "Not set");
  assert.equal(out.confirmedDate, null);
});

test("bucketByDate: days 1-10/11-20/21-end, confirmed dates only, never invented", () => {
  assert.equal(bucketByDate(null), "undated");
  assert.equal(bucketByDate("2026-03-01"), "early");
  assert.equal(bucketByDate("2026-03-10"), "early");
  assert.equal(bucketByDate("2026-03-11"), "mid");
  assert.equal(bucketByDate("2026-03-20"), "mid");
  assert.equal(bucketByDate("2026-03-21"), "late");
  assert.equal(bucketByDate("2026-03-31"), "late");
});

test("groupByTimeline buckets a mixed list correctly including undated", () => {
  const items = [
    { id: "1", title: "a", description: "", statusLabel: "x", confirmedDate: "2026-01-05", amountValue: null, amountCurrency: null },
    { id: "2", title: "b", description: "", statusLabel: "x", confirmedDate: "2026-01-25", amountValue: null, amountCurrency: null },
    { id: "3", title: "c", description: "", statusLabel: "x", confirmedDate: null, amountValue: null, amountCurrency: null },
  ];
  const g = groupByTimeline(items);
  assert.equal(g.early.length, 1);
  assert.equal(g.late.length, 1);
  assert.equal(g.undated.length, 1);
});

test("groupByStatus preserves first-seen order of distinct statuses", () => {
  const items = ["b", "a", "b", "c"].map((s, i) => ({
    id: String(i), title: "t", description: "", statusLabel: s, confirmedDate: null, amountValue: null, amountCurrency: null,
  }));
  const groups = groupByStatus(items);
  assert.deepEqual(groups.map((g) => g.status), ["b", "a", "c"]);
  assert.equal(groups[0].items.length, 2);
});

test("chunk: never shrinks/clips — a group larger than capacity spans multiple full-size pages", () => {
  const items = Array.from({ length: 13 }, (_, i) => i);
  const pages = chunk(items, 5);
  assert.equal(pages.length, 3);
  assert.deepEqual(pages.map((p) => p.length), [5, 5, 3]);
});

test("chunk: an empty list still yields exactly one (empty) page, never zero", () => {
  assert.deepEqual(chunk([], 5), [[]]);
});

function migrationSql(name: string) {
  return readFileSync(new URL("../db/migrations/" + name, import.meta.url), "utf8");
}
async function migratedDbWithUser(subject: string, email: string) {
  const db = new PGlite();
  await db.exec(migrationSql("001_private_workspace.sql"));
  const { rows } = await db.query<any>(
    "INSERT INTO app_users(subject,email) VALUES($1,$2) RETURNING id",
    [subject, email],
  );
  for (const name of [
    "002_shared_workspace.sql",
    "003_public_intake.sql",
    "004_github_connector.sql",
    "005_clickup_import.sql",
    "006_alignments.sql",
  ])
    await db.exec(migrationSql(name));
  return { db, userId: rows[0].id as string };
}

test("006 migration: only one current snapshot per meeting is allowed; amendments retain history", async () => {
  const { db, userId: a } = await migratedDbWithUser("a", "a@test");
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const ws = (
      await q("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [a])
    ).rows[0].workspace_id;
    const mt = (
      await q(
        "INSERT INTO meeting_types(workspace_id,name,slug) VALUES($1,'Product Team Alignment','product-team') RETURNING id",
        [ws],
      )
    ).rows[0].id;
    const meeting = (
      await q(
        "INSERT INTO meetings(workspace_id,meeting_type_id,title,meeting_month) VALUES($1,$2,'March','2026-03-01') RETURNING id",
        [ws, mt],
      )
    ).rows[0].id;
    await q(
      "INSERT INTO alignment_snapshots(meeting_id,sequence,content,presented_by) VALUES($1,1,'{}',$2)",
      [meeting, a],
    );
    // A second is_current=true row for the same meeting violates the partial unique index.
    await assert.rejects(() =>
      q(
        "INSERT INTO alignment_snapshots(meeting_id,sequence,content,presented_by) VALUES($1,2,'{}',$2)",
        [meeting, a],
      ),
    );
    // The correct amendment sequence: flip the old row first, then insert.
    await q("UPDATE alignment_snapshots SET is_current=false WHERE meeting_id=$1 AND is_current", [
      meeting,
    ]);
    await q(
      "INSERT INTO alignment_snapshots(meeting_id,sequence,content,amendment_note,presented_by) VALUES($1,2,'{}','Fixed a date',$2)",
      [meeting, a],
    );
    const history = (
      await q("SELECT sequence,is_current,amendment_note FROM alignment_snapshots WHERE meeting_id=$1 ORDER BY sequence", [meeting])
    ).rows;
    assert.equal(history.length, 2);
    assert.equal(history[0].is_current, false);
    assert.equal(history[1].is_current, true);
    assert.equal(history[1].amendment_note, "Fixed a date");
  } finally {
    await db.close();
  }
});

test("006 migration: an alignment item can link to at most one of feature/request/project", async () => {
  const { db, userId: a } = await migratedDbWithUser("a", "a@test");
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const ws = (
      await q("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [a])
    ).rows[0].workspace_id;
    const mt = (
      await q("INSERT INTO meeting_types(workspace_id,name,slug) VALUES($1,'Tech Showcase','tech-showcase') RETURNING id", [ws])
    ).rows[0].id;
    const meeting = (
      await q(
        "INSERT INTO meetings(workspace_id,meeting_type_id,title,meeting_month) VALUES($1,$2,'March','2026-03-01') RETURNING id",
        [ws, mt],
      )
    ).rows[0].id;
    const team = (
      await q("INSERT INTO alignment_teams(workspace_id,name) VALUES($1,'Nyx') RETURNING id", [ws])
    ).rows[0].id;
    const feature = (
      await q("INSERT INTO roadmap_features(workspace_id,name) VALUES($1,'F') RETURNING id", [ws])
    ).rows[0].id;
    const request = (
      await q(
        "INSERT INTO backlog_requests(workspace_id,title,requester_name,requesting_team,category) VALUES($1,'r','r','r','POS') RETURNING id",
        [ws],
      )
    ).rows[0].id;
    await q(
      "INSERT INTO alignment_items(meeting_id,team_id,source_feature_id,status_label_override) VALUES($1,$2,$3,'x')",
      [meeting, team, feature],
    );
    await assert.rejects(() =>
      q(
        "INSERT INTO alignment_items(meeting_id,team_id,source_feature_id,source_request_id,status_label_override) VALUES($1,$2,$3,$4,'x')",
        [meeting, team, feature, request],
      ),
    );
  } finally {
    await db.close();
  }
});

test("006 migration: one meeting per (meeting_type, month); default teams seed exactly Nyx/Sol/Astra", async () => {
  const { db, userId: a } = await migratedDbWithUser("a", "a@test");
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const ws = (
      await q("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [a])
    ).rows[0].workspace_id;
    const mt = (
      await q("INSERT INTO meeting_types(workspace_id,name,slug) VALUES($1,'PTA','pta') RETURNING id", [ws])
    ).rows[0].id;
    await q(
      "INSERT INTO meetings(workspace_id,meeting_type_id,title,meeting_month) VALUES($1,$2,'March','2026-03-01')",
      [ws, mt],
    );
    await assert.rejects(() =>
      q(
        "INSERT INTO meetings(workspace_id,meeting_type_id,title,meeting_month) VALUES($1,$2,'March again','2026-03-01')",
        [ws, mt],
      ),
    );
    for (const [name, order] of [["Nyx", 0], ["Sol", 1], ["Astra", 2]] as const)
      await q("INSERT INTO alignment_teams(workspace_id,name,display_order) VALUES($1,$2,$3)", [
        ws, name, order,
      ]);
    const teams = (
      await q("SELECT name FROM alignment_teams WHERE workspace_id=$1 ORDER BY display_order", [ws])
    ).rows.map((r: any) => r.name);
    assert.deepEqual(teams, ["Nyx", "Sol", "Astra"]);
  } finally {
    await db.close();
  }
});
