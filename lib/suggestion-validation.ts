import type { Suggestion, SourceItem } from "./integration-types.ts";
export function validateSuggestion(
  s: Suggestion,
  sources: SourceItem[],
  taskIds: string[],
) {
  if (s.sourceIds.some((id) => !sources.some((source) => source.id === id)))
    throw Error("invalid_model_evidence");
  if (s.existingTaskId && !taskIds.includes(s.existingTaskId))
    throw Error("invalid_model_task");
  const evidence = sources.filter((x) => s.sourceIds.includes(x.id));
  if (s.due && !evidence.some((x) => x.text.includes(s.due)))
    throw Error("unsupported_deadline");
  return {
    ...s,
    requester: evidence.some((x) => x.requester === s.requester)
      ? s.requester
      : "",
    date: evidence[0]?.date || "",
    sources: evidence.map((x) => ({ id: x.id, url: x.url, title: x.title })),
  };
}
