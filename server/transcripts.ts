import "server-only";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { db, audit } from "./db.ts";
import {
  MAX_TRANSCRIPT_CHARS,
  SUPPORTED_TRANSCRIPT_EXTENSIONS,
} from "../lib/transcript-limits.ts";

const SubmitInput = z
  .object({
    title: z.string().trim().min(1).max(200),
    text: z.string().trim().min(1).max(MAX_TRANSCRIPT_CHARS),
    originalLink: z.string().url().max(2000).optional(),
    meetingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    filename: z.string().max(260).optional(),
  })
  .strict();

function assertSupportedFormat(filename?: string) {
  if (!filename) return; // a plain paste has no filename at all — always allowed
  const lower = filename.toLowerCase();
  if (!SUPPORTED_TRANSCRIPT_EXTENSIONS.some((ext) => lower.endsWith(ext)))
    throw Error("unsupported_format");
}

// Manual transcript paste/upload (PRD §9): no direct Claude chat/Project
// connector exists, so this is the only path for that content. Private by
// default, like any other source_records row — only the owner can later share
// it via shareSourceRecord(). Untrusted input (filename, text, URL) is treated
// as data: validated/bounded here, size-capped, and the URL is re-validated by
// zod's own url() check rather than trusted as already-safe.
export async function submitManualTranscript(user: string, body: unknown) {
  const input = SubmitInput.parse(body);
  assertSupportedFormat(input.filename);
  const externalId = "manual:" + randomUUID();
  const { rows } = await db().query(
    `INSERT INTO source_records(owner_user_id,provider,external_id,title,excerpt,url,occurred_at,visibility)
     VALUES($1,'manual',$2,$3,$4,$5,$6,'private')
     RETURNING id`,
    [
      user,
      externalId,
      input.title,
      input.text,
      input.originalLink ?? null,
      input.meetingDate ?? null,
    ],
  );
  await audit(user, "transcript.submitted", {
    sourceRecordId: rows[0].id,
    hasOriginalLink: !!input.originalLink,
  });
  return { id: rows[0].id };
}

export async function listOwnSources(user: string, provider?: string) {
  const { rows } = await db().query(
    provider
      ? "SELECT id,provider,external_id,title,url,occurred_at,visibility,shared_at FROM source_records WHERE owner_user_id=$1 AND provider=$2 ORDER BY created_at DESC LIMIT 200"
      : "SELECT id,provider,external_id,title,url,occurred_at,visibility,shared_at FROM source_records WHERE owner_user_id=$1 ORDER BY created_at DESC LIMIT 200",
    provider ? [user, provider] : [user],
  );
  return rows;
}

const ShareInput = z.object({ sourceRecordId: z.string().uuid() }).strict();

// The core private-source-sharing gate (PRD §4: distinct from a PM approving a
// record change). Only the owner can share their own private evidence — this
// makes it available for PM review; it does NOT publish it or change any shared
// record by itself.
// GitHub facts are never owner-toggleable — they're workspace-shared,
// immediate, no-approval facts by design (server/connectors/github.ts), not an
// individual's private evidence, so they're excluded here even though the
// connecting user is technically the row's owner_user_id.
export async function shareSourceRecord(user: string, body: unknown) {
  const input = ShareInput.parse(body);
  const { rowCount } = await db().query(
    "UPDATE source_records SET visibility='shared', shared_by=$2, shared_at=now() WHERE id=$1 AND owner_user_id=$2 AND visibility='private' AND provider<>'github'",
    [input.sourceRecordId, user],
  );
  if (!rowCount) throw Error("not_found");
  await audit(user, "source.shared", { sourceRecordId: input.sourceRecordId });
  return { shared: true };
}

export async function unshareSourceRecord(user: string, body: unknown) {
  const input = ShareInput.parse(body);
  const { rowCount } = await db().query(
    "UPDATE source_records SET visibility='private', shared_by=NULL, shared_at=NULL WHERE id=$1 AND owner_user_id=$2 AND visibility='shared' AND provider<>'github'",
    [input.sourceRecordId, user],
  );
  if (!rowCount) throw Error("not_found");
  await audit(user, "source.unshared", { sourceRecordId: input.sourceRecordId });
  return { unshared: true };
}
