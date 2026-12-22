// Typed picker functions for every public (no-login) view (PRD §4's field
// allowlists). Each function builds a brand-new object literal from the DB row —
// never spreads the row and never deletes a key — so a new private column added to
// the underlying table later is omitted by default and must be added here by hand
// to ever reach a public response. Paired with an SQL-level column allowlist in
// server/public-api.ts as a second, redundant layer.

export type PublicBacklogItem = {
  id: string;
  reference: string;
  title: string;
  requesterName: string;
  requestingTeam: string;
  category: string;
  status: string;
  confirmedDeliveryDate: string | null;
};
export function toPublicBacklogItem(row: {
  id: string;
  reference: string;
  title: string;
  requester_name: string;
  requesting_team: string;
  category: string;
  status: string;
  confirmed_delivery_date: string | null;
}): PublicBacklogItem {
  return {
    id: row.id,
    reference: row.reference,
    title: row.title,
    requesterName: row.requester_name,
    requestingTeam: row.requesting_team,
    category: row.category,
    status: row.status,
    confirmedDeliveryDate: row.confirmed_delivery_date,
  };
}

export type PublicRoadmapItem = {
  id: string;
  name: string;
  status: string;
  confirmedTargetDate: string | null;
  publishedSummary: string | null;
  publishedTeamInfo: string | null;
};
export function toPublicRoadmapItem(row: {
  id: string;
  name: string;
  status: string;
  confirmed_target_date: string | null;
  published_summary: string | null;
  published_team_info: string | null;
}): PublicRoadmapItem {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    confirmedTargetDate: row.confirmed_target_date,
    publishedSummary: row.published_summary,
    publishedTeamInfo: row.published_team_info,
  };
}

export type PublicProjectItem = {
  id: string;
  name: string;
  accountOrPartner: string | null;
  publicDescription: string | null;
  status: string;
  participatingTeams: string[];
  ownerName: string | null;
  approvedSummary: string | null;
  publicNextActions: string[];
  targetDateStart: string | null;
  targetDateEnd: string | null;
};
export function toPublicProjectItem(row: {
  id: string;
  name: string;
  account_or_partner: string | null;
  public_description: string | null;
  status: string;
  participating_teams: string[];
  owner_display_name: string | null;
  approved_summary: string | null;
  public_next_actions: string[];
  target_date_start: string | null;
  target_date_end: string | null;
}): PublicProjectItem {
  return {
    id: row.id,
    name: row.name,
    accountOrPartner: row.account_or_partner,
    publicDescription: row.public_description,
    status: row.status,
    participatingTeams: row.participating_teams,
    ownerName: row.owner_display_name,
    approvedSummary: row.approved_summary,
    publicNextActions: row.public_next_actions,
    targetDateStart: row.target_date_start,
    targetDateEnd: row.target_date_end,
  };
}

// Next.js searchParams values can be string | string[] | undefined (repeated query
// params); public pages take the first value rather than erroring on an array.
export function flattenSearchParams(
  sp: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) {
    const first = Array.isArray(v) ? v[0] : v;
    if (first !== undefined) out[k] = first;
  }
  return out;
}

export const CATEGORIES = [
  "Loyalty",
  "Ordering",
  "Admin",
  "Waiter",
  "Internal tools",
  "POS",
] as const;
