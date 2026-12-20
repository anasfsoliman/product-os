import test from "node:test";
import assert from "node:assert/strict";
import {
  toPublicBacklogItem,
  toPublicRoadmapItem,
  toPublicProjectItem,
  flattenSearchParams,
  CATEGORIES,
} from "../lib/public-views.ts";
import { camelToSnake } from "../lib/proposal-types.ts";

// Sentinel fixture: every column (public and private) gets a unique marker. If a
// picker function is ever edited to spread the row instead of building a literal,
// a private marker would leak into the output and this test catches it immediately
// — independent of remembering to update any allowlist constant.
test("toPublicBacklogItem exposes only the PRD-allowlisted backlog fields", () => {
  const row = {
    id: "SENTINEL_id",
    reference: "SENTINEL_reference",
    title: "SENTINEL_title",
    requester_name: "SENTINEL_requester_name",
    requesting_team: "SENTINEL_requesting_team",
    category: "SENTINEL_category",
    status: "SENTINEL_status",
    confirmed_delivery_date: "SENTINEL_confirmed_delivery_date",
    // Private fields that must never appear in the picker's output, even if present
    // on the row passed in (simulating a future SELECT * mistake upstream).
    problem: "PRIVATE_problem",
    expected_outcome: "PRIVATE_expected_outcome",
    client_or_brand: "PRIVATE_client_or_brand",
    assigned_pm_id: "PRIVATE_assigned_pm_id",
    estimate_design_days: "PRIVATE_estimate_design_days",
  } as any;
  const out = toPublicBacklogItem(row);
  const serialized = JSON.stringify(out);
  assert.ok(!serialized.includes("PRIVATE_"), serialized);
  assert.deepEqual(Object.keys(out).sort(), [
    "category",
    "confirmedDeliveryDate",
    "id",
    "reference",
    "requesterName",
    "requestingTeam",
    "status",
    "title",
  ]);
});

test("toPublicRoadmapItem exposes only the PRD-allowlisted roadmap fields", () => {
  const row = {
    id: "x",
    name: "x",
    status: "x",
    confirmed_target_date: "x",
    published_summary: "x",
    published_team_info: "x",
    description: "PRIVATE_description",
    blockers: "PRIVATE_blockers",
    risks: "PRIVATE_risks",
    estimate_confirmed: "PRIVATE_estimate_confirmed",
  } as any;
  const out = toPublicRoadmapItem(row);
  assert.ok(!JSON.stringify(out).includes("PRIVATE_"));
});

test("toPublicProjectItem exposes only the PRD-allowlisted project fields, never the raw owner row", () => {
  const row = {
    id: "x",
    name: "x",
    account_or_partner: "x",
    public_description: "x",
    status: "x",
    participating_teams: ["Product"],
    owner_display_name: "Owner Name",
    approved_summary: "x",
    public_next_actions: ["Next"],
    target_date_start: "x",
    target_date_end: "x",
    private_commercial_notes: "PRIVATE_private_commercial_notes",
    owner_user_id: "PRIVATE_owner_user_id",
  } as any;
  const out = toPublicProjectItem(row);
  assert.ok(!JSON.stringify(out).includes("PRIVATE_"));
  assert.equal(out.ownerName, "Owner Name");
});

test("flattenSearchParams takes the first value of a repeated query param and drops undefined", () => {
  assert.deepEqual(
    flattenSearchParams({ q: ["first", "second"], status: "Planned", team: undefined }),
    { q: "first", status: "Planned" },
  );
});

test("CATEGORIES is exactly the PRD's six categories", () => {
  assert.deepEqual([...CATEGORIES], [
    "Loyalty", "Ordering", "Admin", "Waiter", "Internal tools", "POS",
  ]);
});

test("camelToSnake matches every field name used in lib/proposal-types.ts", () => {
  assert.equal(camelToSnake("assignedPmId"), "assigned_pm_id");
  assert.equal(camelToSnake("estimateDesignNa"), "estimate_design_na");
  assert.equal(camelToSnake("publicNextActions"), "public_next_actions");
  assert.equal(camelToSnake("ownerUserId"), "owner_user_id");
  assert.equal(camelToSnake("status"), "status");
});
