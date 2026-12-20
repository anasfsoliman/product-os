import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { parseToolResult } from "../lib/anthropic-parsing.ts";

const schema = z.object({ suggestions: z.array(z.string()) });

test("parseToolResult extracts and validates the forced tool_use block", () => {
  const output = {
    content: [
      { type: "text", text: "thinking out loud" },
      { type: "tool_use", name: "task_suggestions", input: { suggestions: ["Review plan"] } },
    ],
  };
  assert.deepEqual(parseToolResult(output, schema, "task_suggestions"), {
    suggestions: ["Review plan"],
  });
});

test("parseToolResult rejects a missing tool_use block or the wrong tool name", () => {
  assert.throws(
    () => parseToolResult({ content: [{ type: "text", text: "no tool call" }] }, schema, "task_suggestions"),
    /model_response_invalid/,
  );
  assert.throws(
    () =>
      parseToolResult(
        { content: [{ type: "tool_use", name: "other_tool", input: { suggestions: [] } }] },
        schema,
        "task_suggestions",
      ),
    /model_response_invalid/,
  );
});

test("parseToolResult rejects a tool_use input that fails schema validation", () => {
  assert.throws(() =>
    parseToolResult(
      { content: [{ type: "tool_use", name: "task_suggestions", input: { suggestions: "not an array" } }] },
      schema,
      "task_suggestions",
    ),
  );
});
