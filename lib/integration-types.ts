import { z } from "zod";
export const Provider = z.enum([
  "notion",
  "clickup",
  "readai",
  "gmail",
  "github",
]);
export type Provider = z.infer<typeof Provider>;
export const Mapping = z
  .object({
    dataSourceId: z.string().uuid(),
    title: z.string().min(1),
    status: z.string().min(1),
    doneStatus: z.string().min(1),
    initialStatus: z.string().min(1),
    priority: z.string().optional(),
    priorities: z
      .object({ High: z.string(), Medium: z.string(), Low: z.string() })
      .optional(),
    due: z.string().optional(),
    order: z.string().optional(),
    action: z.string().optional(),
    source: z.string().optional(),
  })
  .strict();
export type Mapping = z.infer<typeof Mapping>;
export type NotionTask = {
  id: string;
  title: string;
  action: string;
  status: string;
  priority: string;
  due: string;
  order: number | null;
  editedAt: string;
  url: string;
  completed: boolean;
};
export type SourceItem = {
  id: string;
  provider: string;
  title: string;
  text: string;
  url: string;
  requester: string;
  date: string;
};
export const Suggestion = z
  .object({
    title: z.string().min(1).max(300),
    action: z.string().min(1).max(2000),
    context: z.string().max(1500),
    priority: z.enum(["High", "Medium", "Low"]),
    due: z.string().regex(/^$|^\d{4}-\d{2}-\d{2}$/),
    sourceIds: z.array(z.string()).min(1).max(10),
    requester: z.string().max(200),
    date: z.string().max(30),
    existingTaskId: z.string().nullable(),
  })
  .strict();
export type Suggestion = z.infer<typeof Suggestion>;
export type StoredSuggestion = Suggestion & {
  id: string;
  status: string;
  sources: { id: string; url: string; title: string }[];
};
export const TaskPatch = z
  .object({
    title: z.string().min(1).max(300).optional(),
    action: z.string().max(2000).optional(),
    status: z.string().optional(),
    priority: z.enum(["High", "Medium", "Low"]).optional(),
    due: z
      .string()
      .regex(/^$|^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  })
  .strict();
export const ProposalInput = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("create"),
    suggestionId: z.string().uuid(),
    patch: TaskPatch,
  }),
  z.object({
    kind: z.literal("update"),
    pageId: z.string().uuid(),
    expectedEditedAt: z.string().min(1),
    patch: TaskPatch,
    suggestionId: z.string().uuid().optional(),
  }),
  z.object({
    kind: z.literal("reorder"),
    pageId: z.string().uuid(),
    targetId: z.string().uuid(),
  }),
]);
export type ProposalInput = z.infer<typeof ProposalInput>;
export function safeLink(value: string) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
}
