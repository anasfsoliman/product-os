import test from "node:test";
import assert from "node:assert/strict";
import { groupByStatusOrdered } from "../lib/board-view.ts";
import { computeTimelinePositions } from "../lib/roadmap-timeline.ts";

test("groupByStatusOrdered: columns follow the lifecycle order, not insertion order", () => {
  const items = [
    { id: "1", status: "Delivered" },
    { id: "2", status: "Pending alignment" },
    { id: "3", status: "Pending alignment" },
  ];
  const columns = groupByStatusOrdered(items, [
    "Pending alignment",
    "Pending estimation",
    "Delivered",
  ]);
  assert.deepEqual(
    columns.map((c) => c.status),
    ["Pending alignment", "Delivered"], // empty "Pending estimation" column omitted
  );
  assert.equal(columns[0].items.length, 2);
  assert.equal(columns[1].items.length, 1);
});

test("groupByStatusOrdered: a status outside the known order still gets its own column", () => {
  const items = [{ id: "1", status: "Mystery status" }];
  const columns = groupByStatusOrdered(items, ["Planned", "Delivered"]);
  assert.equal(columns.length, 1);
  assert.equal(columns[0].status, "Mystery status");
});

test("groupByStatusOrdered: empty items produce no columns", () => {
  assert.deepEqual(groupByStatusOrdered([], ["Planned", "Delivered"]), []);
});

test("computeTimelinePositions: earliest date is 0%, latest is 100%, middle is proportional", () => {
  const items = [
    { id: "a", confirmedTargetDate: "2026-01-01" },
    { id: "b", confirmedTargetDate: "2026-02-01" }, // 31 days after a, 59 before c (span 90)
    { id: "c", confirmedTargetDate: "2026-04-01" },
  ];
  const { scheduled, unscheduled, rangeStart, rangeEnd } = computeTimelinePositions(items);
  assert.equal(unscheduled.length, 0);
  assert.equal(rangeStart, "2026-01-01");
  assert.equal(rangeEnd, "2026-04-01");
  const byId = Object.fromEntries(scheduled.map((p) => [p.item.id, p.positionPercent]));
  assert.equal(byId.a, 0);
  assert.equal(byId.c, 100);
  assert.ok(byId.b > 0 && byId.b < 100);
});

test("computeTimelinePositions: items with no confirmed date are never given a fabricated position", () => {
  const items = [
    { id: "a", confirmedTargetDate: "2026-01-01" },
    { id: "b", confirmedTargetDate: null },
  ];
  const { scheduled, unscheduled } = computeTimelinePositions(items);
  assert.equal(scheduled.length, 1);
  assert.equal(unscheduled.length, 1);
  assert.equal(unscheduled[0].id, "b");
});

test("computeTimelinePositions: a single shared date centers at 50% rather than dividing by zero", () => {
  const items = [
    { id: "a", confirmedTargetDate: "2026-01-01" },
    { id: "b", confirmedTargetDate: "2026-01-01" },
  ];
  const { scheduled } = computeTimelinePositions(items);
  assert.equal(scheduled[0].positionPercent, 50);
  assert.equal(scheduled[1].positionPercent, 50);
});

test("computeTimelinePositions: all-unscheduled items produce an empty, not NaN-filled, layout", () => {
  const items = [{ id: "a", confirmedTargetDate: null }];
  const { scheduled, unscheduled, rangeStart, rangeEnd } = computeTimelinePositions(items);
  assert.deepEqual(scheduled, []);
  assert.equal(unscheduled.length, 1);
  assert.equal(rangeStart, null);
  assert.equal(rangeEnd, null);
});
