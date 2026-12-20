import "server-only";
import { z } from "zod";
import { db, audit } from "./db.ts";
import { requireMember } from "./workspace-auth.ts";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const PublishFeatureInput = z
  .object({
    workspaceId: z.string().uuid(),
    featureId: z.string().min(1),
  })
  .strict();

// The ONLY path that creates/refreshes a shared roadmap_features row from a user's
// private workspace_state.data.features[] blob content — explicit, PM-triggered,
// never automatic (PRD: "never auto-publish"). Idempotent upsert keyed on
// (domain_feature_owner_id, domain_feature_id), so re-publishing after editing the
// blob updates the shadow's descriptive fields without duplicating rows.
//
// Deliberately narrow: only identity/description/priority/target-date are copied.
// Status, owner, estimates, published summaries, blockers/risks are left untouched
// (null on first publish) because they belong to the new shared governed lifecycle,
// not the blob's own internal authoring Stage (lib/domain.ts STAGES is a different,
// finer-grained PRD-authoring pipeline — PRD: "keep the detailed feature lifecycle
// statuses intact" — so it is never translated into the new 10-status field here).
export async function publishFeature(callerUserId: string, body: unknown) {
  const input = PublishFeatureInput.parse(body);
  await requireMember(callerUserId, input.workspaceId, "pm");
  const { rows } = await db().query(
    "SELECT data FROM workspace_state WHERE user_id=$1",
    [callerUserId],
  );
  const features: any[] = rows[0]?.data?.features || [];
  const feature = features.find((f) => f.id === input.featureId);
  if (!feature) throw Error("not_found");
  const targetDate =
    typeof feature.target === "string" && ISO_DATE.test(feature.target)
      ? feature.target
      : null;
  const { rows: published } = await db().query(
    `INSERT INTO roadmap_features(workspace_id, name, description, priority, target_date, domain_feature_owner_id, domain_feature_id)
     VALUES($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (domain_feature_owner_id, domain_feature_id)
     DO UPDATE SET name=EXCLUDED.name, description=EXCLUDED.description, priority=EXCLUDED.priority,
       target_date=EXCLUDED.target_date, version=roadmap_features.version+1, updated_at=now()
     RETURNING id, version`,
    [
      input.workspaceId,
      feature.name,
      feature.description || "",
      feature.priority || null,
      targetDate,
      callerUserId,
      feature.id,
    ],
  );
  await audit(callerUserId, "feature.published", {
    workspaceId: input.workspaceId,
    featureId: feature.id,
    roadmapFeatureId: published[0].id,
  });
  return { id: published[0].id, version: published[0].version };
}
