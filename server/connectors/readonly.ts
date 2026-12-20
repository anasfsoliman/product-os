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
    const { items, complete } = await readContent(p, settings, (url) =>
      jsonFetch(
        url,
        {
          headers: {
            Authorization: p === "clickup" ? access : "Bearer " + access,
          },
        },
        p,
      ),
    );
    await db().query(
      "UPDATE connections SET last_sync=now(),last_error=$3 WHERE user_id=$1 AND provider=$2",
      [
        user,
        p,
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
