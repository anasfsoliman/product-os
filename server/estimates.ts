import "server-only";
import { z } from "zod";
import { db, audit } from "./db.ts";
import { requireMember } from "./workspace-auth.ts";
import { updateVersioned, type EntityTable } from "./concurrency.ts";
import { camelToSnake } from "../lib/proposal-types.ts";
import { nextStatusAfterEstimateSave } from "../lib/estimate-transition.ts";

const EstimateInput = z
  .object({
    workspaceId: z.string().uuid(),
    entityTable: z.enum(["backlog_requests", "roadmap_features"]),
    targetId: z.string().uuid(),
    targetVersion: z.number().int(),
    estimateDesignDays: z.number().nonnegative().nullable().optional(),
    estimateEngineeringDays: z.number().nonnegative().nullable().optional(),
    estimateDesignNa: z.boolean().optional(),
    estimateEngineeringNa: z.boolean().optional(),
    estimateConfirmed: z.boolean().optional(),
  })
  .strict();

// Direct PM edit to estimates — an intentional user action, no second approval
// needed. When the save makes the estimate complete AND confirmed while the
// record is still in Pending estimation, this automatically applies the one
// PRD-approved automation exception; every other status transition still
// requires the normal approval-gated proposal path.
export async function saveEstimate(user: string, body: unknown) {
  const input = EstimateInput.parse(body);
  await requireMember(user, input.workspaceId, "pm");
  const fields: Record<string, unknown> = {};
  for (const k of [
    "estimateDesignDays",
    "estimateEngineeringDays",
    "estimateDesignNa",
    "estimateEngineeringNa",
    "estimateConfirmed",
  ] as const)
    if (input[k] !== undefined) fields[camelToSnake(k)] = input[k];
  if (!Object.keys(fields).length) throw Error("invalid_request");

  const version = await updateVersioned(
    (sql, values) => db().query(sql, values),
    input.entityTable as EntityTable,
    input.targetId,
    input.targetVersion,
    fields,
  );

  const { rows } = await db().query(
    `SELECT status, estimate_design_days, estimate_engineering_days,
            estimate_design_na, estimate_engineering_na, estimate_confirmed
     FROM ${input.entityTable} WHERE id=$1 AND workspace_id=$2`,
    [input.targetId, input.workspaceId],
  );
  const r = rows[0];
  const next = r
    ? nextStatusAfterEstimateSave({
        status: r.status,
        estimateDesignDays: r.estimate_design_days !== null ? Number(r.estimate_design_days) : null,
        estimateEngineeringDays:
          r.estimate_engineering_days !== null ? Number(r.estimate_engineering_days) : null,
        estimateDesignNa: r.estimate_design_na,
        estimateEngineeringNa: r.estimate_engineering_na,
        estimateConfirmed: r.estimate_confirmed,
      })
    : null;

  let finalVersion = version;
  if (next) {
    const { rows: updated } = await db().query(
      `UPDATE ${input.entityTable} SET status=$2, version=version+1, updated_at=now() WHERE id=$1 AND version=$3 RETURNING version`,
      [input.targetId, next, version],
    );
    if (updated.length) {
      finalVersion = updated[0].version;
      await audit(user, "estimate.confirmed_transition", {
        entityTable: input.entityTable,
        targetId: input.targetId,
        newStatus: next,
      });
    }
  }
  await audit(user, "estimate.saved", { entityTable: input.entityTable, targetId: input.targetId });
  return { version: finalVersion, transitioned: !!next };
}
