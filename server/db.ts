import "server-only";
import pg from "pg";
import { env } from "./config.ts";
let pool: pg.Pool | undefined;
export function db() {
  return (pool ||= new pg.Pool({
    connectionString: env("DATABASE_URL"),
    max: 3,
    idleTimeoutMillis: 20000,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
  }));
}
export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>) {
  const c = await db().connect();
  try {
    await c.query("BEGIN");
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export async function audit(
  user: string | null,
  action: string,
  metadata: Record<string, unknown> = {},
) {
  await db().query(
    "INSERT INTO audit_events(user_id,action,metadata) VALUES($1,$2,$3)",
    [user, action, JSON.stringify(metadata)],
  );
}
export async function rateLimit(user: string, operation: string, max = 30) {
  const bucket = Math.floor(Date.now() / 60000);
  const { rows } = await db().query(
    "INSERT INTO rate_limits(user_id,operation,bucket,count) VALUES($1,$2,$3,1) ON CONFLICT(user_id,operation,bucket) DO UPDATE SET count=rate_limits.count+1 RETURNING count",
    [user, operation, bucket],
  );
  if (rows[0].count > max) throw Error("rate_limited");
}
// Mirrors rateLimit() for anonymous callers (no user_id to key on). bucketKey must
// already be a hash, never a raw IP — see server/public-intake.ts.
export async function publicRateLimit(
  bucketKey: string,
  operation: string,
  max: number,
) {
  const bucket = Math.floor(Date.now() / 60000);
  const { rows } = await db().query(
    "INSERT INTO public_rate_limits(bucket_key,operation,bucket,count) VALUES($1,$2,$3,1) ON CONFLICT(bucket_key,operation,bucket) DO UPDATE SET count=public_rate_limits.count+1 RETURNING count",
    [bucketKey, operation, bucket],
  );
  if (rows[0].count > max) throw Error("rate_limited_public");
}
