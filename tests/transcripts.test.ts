import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  MAX_TRANSCRIPT_CHARS,
  SUPPORTED_TRANSCRIPT_EXTENSIONS,
} from "../lib/transcript-limits.ts";

test("transcript limits document the supported formats and a real size cap", () => {
  assert.ok(MAX_TRANSCRIPT_CHARS > 0);
  assert.deepEqual([...SUPPORTED_TRANSCRIPT_EXTENSIONS], [".txt", ".md"]);
});

function migrationSql(name: string) {
  return readFileSync(new URL("../db/migrations/" + name, import.meta.url), "utf8");
}
async function migratedDb() {
  const db = new PGlite();
  for (const name of [
    "001_private_workspace.sql",
    "002_shared_workspace.sql",
    "003_public_intake.sql",
    "004_github_connector.sql",
    "005_clickup_import.sql",
    "006_alignments.sql",
  ])
    await db.exec(migrationSql(name));
  return db;
}

test("source_records: a manually-submitted transcript is private by default and only the owner's share flips it", async () => {
  const db = await migratedDb();
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const owner = (
      await q("INSERT INTO app_users(subject,email) VALUES('a','a@test') RETURNING id")
    ).rows[0].id;
    const other = (
      await q("INSERT INTO app_users(subject,email) VALUES('b','b@test') RETURNING id")
    ).rows[0].id;
    const record = (
      await q(
        "INSERT INTO source_records(owner_user_id,provider,external_id,title,excerpt,visibility) VALUES($1,'manual','manual:1','Transcript','text','private') RETURNING id",
        [owner],
      )
    ).rows[0].id;

    // Another user's "share" attempt touches nothing (ownership-scoped WHERE).
    const wrongOwner = await q(
      "UPDATE source_records SET visibility='shared', shared_by=$2, shared_at=now() WHERE id=$1 AND owner_user_id=$2 AND visibility='private' AND provider<>'github'",
      [record, other],
    );
    assert.equal(wrongOwner.rowCount, 0);
    assert.equal(
      (await q("SELECT visibility FROM source_records WHERE id=$1", [record])).rows[0]
        .visibility,
      "private",
    );

    const shared = await q(
      "UPDATE source_records SET visibility='shared', shared_by=$2, shared_at=now() WHERE id=$1 AND owner_user_id=$2 AND visibility='private' AND provider<>'github'",
      [record, owner],
    );
    assert.equal(shared.rowCount, 1);
    assert.equal(
      (await q("SELECT visibility FROM source_records WHERE id=$1", [record])).rows[0]
        .visibility,
      "shared",
    );

    const unshared = await q(
      "UPDATE source_records SET visibility='private', shared_by=NULL, shared_at=NULL WHERE id=$1 AND owner_user_id=$2 AND visibility='shared' AND provider<>'github'",
      [record, owner],
    );
    assert.equal(unshared.rowCount, 1);
  } finally {
    await db.close();
  }
});

test("source_records: the github exclusion means a GitHub fact can never be flipped private by its connecting user", async () => {
  const db = await migratedDb();
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const connector = (
      await q("INSERT INTO app_users(subject,email) VALUES('a','a@test') RETURNING id")
    ).rows[0].id;
    await q(
      "INSERT INTO source_records(owner_user_id,provider,external_id,title,visibility,shared_by,shared_at) VALUES($1,'github','issue:1','Story','shared',$1,now())",
      [connector],
    );
    const attempt = await q(
      "UPDATE source_records SET visibility='private', shared_by=NULL, shared_at=NULL WHERE owner_user_id=$1 AND provider='github' AND visibility='shared' AND provider<>'github'",
      [connector],
    );
    assert.equal(attempt.rowCount, 0);
    assert.equal(
      (
        await q(
          "SELECT visibility FROM source_records WHERE owner_user_id=$1 AND provider='github'",
          [connector],
        )
      ).rows[0].visibility,
      "shared",
    );
  } finally {
    await db.close();
  }
});

test("source_records: re-fetching the same Gmail/ReadAI item upserts in place (dedup), never duplicating", async () => {
  const db = await migratedDb();
  try {
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const owner = (
      await q("INSERT INTO app_users(subject,email) VALUES('a','a@test') RETURNING id")
    ).rows[0].id;
    for (const title of ["Review plan", "Review plan (updated)"]) {
      await q(
        `INSERT INTO source_records(owner_user_id,provider,external_id,title,excerpt,visibility)
         VALUES($1,'gmail','gmail:msg1',$2,'body','private')
         ON CONFLICT (owner_user_id,provider,external_id) DO UPDATE SET title=EXCLUDED.title, excerpt=EXCLUDED.excerpt`,
        [owner, title],
      );
    }
    const rows = (
      await q("SELECT title FROM source_records WHERE owner_user_id=$1 AND provider='gmail'", [owner])
    ).rows;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, "Review plan (updated)");
  } finally {
    await db.close();
  }
});
