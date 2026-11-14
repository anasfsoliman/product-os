import { assertProductionAccess } from "@/lib/demo";
export async function api(
  path: string,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
) {
  assertProductionAccess();
  const response = await fetch("/api/os/" + path, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok)
    throw Error(
      (data.error || "request_failed") +
        (data.requestId ? " · " + data.requestId : ""),
    );
  return data;
}
