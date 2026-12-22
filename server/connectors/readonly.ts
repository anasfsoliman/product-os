import "server-only";
import { readContent } from "./source-reader.ts";
import { safeError } from "../http.ts";
import type { Provider, SourceItem } from "../../lib/integration-types.ts";
import { safeLink } from "../../lib/integration-types.ts";
import { token } from "./oauth.ts";
import { jsonFetch } from "../http.ts";
import { db } from "../db.ts";
export type Coverage = {
  provider: string;
  checked: boolean;
  complete: boolean;
  detail: string;
};
export type SourceResult = { items: SourceItem[]; coverage: Coverage };
export async function readSources(
  user: string,
  // GitHub needs cursor pagination and writes, same reason Notion is excluded here;
  // it gets its own connector module (server/connectors/github.ts, a later phase).
  p: Exclude<Provider, "notion" | "github">,
): Promise<SourceResult> {
  const access = await token(user, p);
  const { rows } = await db().query(
    "SELECT settings FROM connections WHERE user_id=$1 AND provider=$2",
    [user, p],
  );
  const settings = rows[0]?.settings || {};
  try {
    const { items, complete, nextCheckpoint } = await readContent(
      p,
      settings,
      (url) =>
        jsonFetch(
          url,
          {
            headers: {
              Authorization: p === "clickup" ? access : "Bearer " + access,
            },
          },
          p,
        ),
      settings.checkpoint,
    );
    // Gmail/ReadAI items get a durable, private-by-default identity (not just
    // the ephemeral in-memory SourceItem[] used for suggestion generation) so
    // the owner can later share one into PM review (server/transcripts.ts) —
    // without this, "private review queue" would have nothing persisted to
    // act on. ClickUp's suggestion-read path is excluded: its real import path
    // (server/connectors/clickup-import.ts) already owns that workflow.
    if (p === "gmail" || p === "readai") {
      for (const item of items) {
        await db().query(
          `INSERT INTO source_records(owner_user_id,provider,external_id,title,excerpt,url,occurred_at,visibility)
           VALUES($1,$2,$3,$4,$5,$6,$7,'private')
           ON CONFLICT (owner_user_id,provider,external_id) DO UPDATE SET
             title=EXCLUDED.title, excerpt=EXCLUDED.excerpt, url=EXCLUDED.url, occurred_at=EXCLUDED.occurred_at`,
          [user, p, item.id, item.title, item.text, item.url || null, item.date || null],
        );
      }
    }
    // Durable checkpoint: Gmail/ReadAI's cursor advances (and their resumable
    // pageToken, if any, is kept) across separate fetch runs, so incremental
    // fetching never silently truncates coverage by re-applying the same
    // bounded-window default every time.
    await db().query(
      "UPDATE connections SET settings=jsonb_set(settings,'{checkpoint}',$3::jsonb), last_sync=now(),last_error=$4 WHERE user_id=$1 AND provider=$2",
      [
        user,
        p,
        JSON.stringify(nextCheckpoint ?? null),
        complete
          ? null
          : "Partial coverage: configured bounded window reached.",
      ],
    );
    return {
      items,
      coverage: {
        provider: p,
        checked: true,
        complete,
        detail: complete
          ? "Configured source window checked."
          : "Partial coverage: only the configured bounded batch was checked.",
      },
    };
  } catch (error) {
    await db().query(
      "UPDATE connections SET last_error=$3 WHERE user_id=$1 AND provider=$2",
      [user, p, safeError(error)],
    );
    throw error;
  }
}
