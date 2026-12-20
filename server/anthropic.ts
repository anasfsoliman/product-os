import "server-only";
import { z } from "zod";
import { env } from "./config.ts";
import { jsonFetch } from "./http.ts";

const API_VERSION = "2023-06-01";

export async function callAnthropic(body: Record<string, unknown>) {
  return jsonFetch(
    "https://api.anthropic.com/v1/messages",
    {
      method: "POST",
      headers: {
        "x-api-key": env("ANTHROPIC_API_KEY"),
        "anthropic-version": API_VERSION,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
    "anthropic",
  );
}

// Pure parsing, kept separate from the network call so it's unit-testable without
// mocking fetch. Anthropic returns structured output as a forced tool_use block.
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

export async function anthropicStructured<T extends z.ZodTypeAny>(opts: {
  schema: T;
  toolName: string;
  system: string;
  input: unknown;
  maxTokens?: number;
}): Promise<z.infer<T>> {
  const output = await callAnthropic({
    model: env("ANTHROPIC_MODEL"),
    max_tokens: opts.maxTokens ?? 6000,
    system: opts.system,
    messages: [{ role: "user", content: JSON.stringify(opts.input) }],
    tools: [
      {
        name: opts.toolName,
        description: "Return the structured result for " + opts.toolName + ".",
        input_schema: z.toJSONSchema(opts.schema),
      },
    ],
    tool_choice: { type: "tool", name: opts.toolName },
  });
  return parseToolResult(output, opts.schema, opts.toolName);
}
