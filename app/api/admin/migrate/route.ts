// Temporary bootstrap route: applies any pending db/migrations/*.sql files
// against the real deployed database, exactly like scripts/migrate.mjs, but
// reusing the app's own already-configured connection (server/db.ts) instead
// of a directly-supplied DATABASE_URL — for a deployment where that value
// isn't retrievable any other way (e.g. marked "sensitive" in Vercel, with
// no access to the underlying Supabase project). Gated by MIGRATE_SECRET, a
// value the deployer sets and can see themselves (unlike DATABASE_URL).
// Delete this file and the matching next.config.ts entry once it's been used.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { db } from "@/server/db";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const secret = new URL(req.url).searchParams.get("secret");
  if (!process.env.MIGRATE_SECRET || secret !== process.env.MIGRATE_SECRET) {
    return new Response("Forbidden", { status: 403 });
  }
  const applied: string[] = [];
  const client = await db().connect();
  try {
    await client.query("SELECT pg_advisory_lock(7303101)");
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const dir = path.join(process.cwd(), "db/migrations");
    const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
    for (const name of files) {
      const sql = await readFile(path.join(dir, name), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const old = await client.query(
        "SELECT checksum FROM schema_migrations WHERE name=$1",
        [name],
      );
      if (old.rows.length) {
        if (old.rows[0].checksum !== checksum)
          throw new Error("Applied migration changed: " + name);
        continue;
      }
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)",
          [name, checksum],
        );
        await client.query("COMMIT");
        applied.push(name);
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      }
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(7303101)");
    client.release();
  }
  return Response.json({ applied });
}
