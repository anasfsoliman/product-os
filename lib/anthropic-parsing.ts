import { z } from "zod";

// Pure parsing, no secrets/env/network — deliberately NOT tagged "server-only" so
// it stays directly unit-testable. Anthropic returns structured output as a forced
// tool_use block; server/anthropic.ts (which DOES hold the API key / network call,
// and is correctly "server-only") calls this internally.
export function parseToolResult<T extends z.ZodTypeAny>(
  output: any,
  schema: T,
  toolName: string,
): z.infer<T> {
  const block = (output?.content || []).find(
    (c: any) => c?.type === "tool_use" && c?.name === toolName,
  );
  if (!block) throw Error("model_response_invalid");
  return schema.parse(block.input);
}
