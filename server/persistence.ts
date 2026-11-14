// Database contracts are shared by the server and PostgreSQL contract tests.
export type Query = (sql: string, values: any[]) => Promise<{ rows: any[] }>;
export async function saveWorkspace(
  query: Query,
  user: string,
  data: unknown,
  version: number,
) {
  const result =
    version === 0
      ? await query(
          "INSERT INTO workspace_state(user_id,data,version) VALUES($1,$2,1) ON CONFLICT(user_id) DO NOTHING RETURNING version",
          [user, JSON.stringify(data)],
        )
      : await query(
          "UPDATE workspace_state SET data=$2,version=version+1,updated_at=now() WHERE user_id=$1 AND version=$3 RETURNING version",
          [user, JSON.stringify(data), version],
        );
  if (!result.rows.length) throw Error("conflict");
  return result.rows[0];
}
export async function consumeFlow(
  query: Query,
  state: string,
  browser: string,
  provider: string,
  user: string | null,
) {
  const result = await query(
    "DELETE FROM oauth_flows WHERE state_hash=$1 AND browser_hash=$2 AND provider=$3 AND user_id IS NOT DISTINCT FROM $4::uuid AND expires_at>now() RETURNING encrypted_payload",
    [state, browser, provider, user],
  );
  if (!result.rows.length) throw Error("forbidden");
  return result.rows[0].encrypted_payload as string;
}
export async function claimProposal(
  query: Query,
  user: string,
  id: string,
  hash: string,
  approved: boolean,
) {
  if (approved !== true) throw Error("approval_required");
  const result = await query(
    "UPDATE write_proposals SET status='executing' WHERE id=$1 AND user_id=$2 AND payload_hash=$3 AND status='pending' AND expires_at>now() RETURNING encrypted_payload",
    [id, user, hash],
  );
  if (!result.rows.length) throw Error("proposal_expired");
  return result.rows[0].encrypted_payload as string;
}
