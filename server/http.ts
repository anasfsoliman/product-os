export class ProviderError extends Error {
  provider: string;
  status: number;
  constructor(provider: string, status: number) {
    super(provider + "_request_failed");
    this.provider = provider;
    this.status = status;
  }
}
export async function jsonFetch(
  url: string,
  init: RequestInit = {},
  provider = "provider",
): Promise<any> {
  const response = await fetch(url, {
    ...init,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new ProviderError(provider, response.status);
  const text = await response.text();
  if (text.length > 3000000) throw Error("provider_response_too_large");
  return text ? JSON.parse(text) : {};
}
export function safeError(error: unknown) {
  if (error instanceof ProviderError)
    return (
      error.provider +
      ": " +
      (error.status === 401
        ? "authorization expired; reconnect"
        : error.status === 429
          ? "rate limit; retry later"
          : "request failed (" + error.status + ")")
    );
  const known = [
    "unauthorized",
    "forbidden",
    "configuration_missing",
    "rate_limited",
    "conflict",
    "approval_required",
    "mapping_required",
    "mapping_invalid",
    "order_property_required",
    "source_incomplete",
    "connection_approval_required",
    "gmail_compliance_required",
    "model_approval_required",
    "readai_registration_required",
    "proposal_expired",
    "duplicate_task",
    "notion_unavailable",
    "write_uncertain",
    "invalid_request",
    "source_changed",
    "order_initialization_required",
    "order_batch_too_large",
    "order_rebalance_required",
    "github_uses_dedicated_endpoints",
    "model_response_invalid",
    "stale_target",
    "dependency_not_ready",
    "not_found",
    "invalid_entity_table",
    "unknown_action_type",
    "action_not_approval_gated",
    "action_not_a_field_change",
    "entity_table_mismatch",
    "create_proposal_not_yet_supported",
    "duplicate_proposal",
    "rate_limited_public",
    "github_graphql_error",
    "unsupported_format",
    "last_admin_required",
  ];
  return error instanceof Error && known.includes(error.message)
    ? error.message
    : "operation_failed";
}
