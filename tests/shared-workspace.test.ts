import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { updateVersioned } from "../server/concurrency.ts";
import { roleAtLeast } from "../lib/roles.ts";

test("role ranking: admin >= pm >= contributor", () => {
  assert.equal(roleAtLeast("admin", "pm"), true);
  assert.equal(roleAtLeast("pm", "admin"), false);
  assert.equal(roleAtLeast("contributor", "contributor"), true);
  assert.equal(roleAtLeast("pm", "contributor"), true);
});

test("002 migration: workspace backfill, dropped task constraint, private isolation, generic concurrency, proposal idempotency", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      readFileSync(
        new URL("../db/migrations/001_private_workspace.sql", import.meta.url),
        "utf8",
      ),
    );
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    // Simulate upgrading an existing installation that already has users.
    const a = (
      await q("INSERT INTO app_users(subject,email) VALUES('a','a@test') RETURNING id")
    ).rows[0].id;
    const b = (
      await q("INSERT INTO app_users(subject,email) VALUES('b','b@test') RETURNING id")
    ).rows[0].id;

    await db.exec(
      readFileSync(
        new URL("../db/migrations/002_shared_workspace.sql", import.meta.url),
        "utf8",
      ),
    );

    // Every pre-existing user lands as admin of their own backfilled workspace.
    const membershipA = (
      await q("SELECT workspace_id,role FROM workspace_members WHERE user_id=$1", [a])
    ).rows;
    assert.equal(membershipA.length, 1);
    assert.equal(membershipA[0].role, "admin");
    const workspaceA = membershipA[0].workspace_id;

    // The obsolete "Notion owns tasks" constraint is gone: native todos can be stored.
    await q("UPDATE workspace_state SET data=$2,version=version+1 WHERE user_id=$1", [
      a,
      JSON.stringify({ todos: [{ title: "Now allowed natively" }], features: [] }),
    ]);

    // Private source records have no workspace_id column at all: no role-based query
    // can ever select another user's private row, structurally, not by convention.
    assert.equal(
      (
        await q(
          "SELECT 1 FROM information_schema.columns WHERE table_name='source_records' AND column_name='workspace_id'",
        )
      ).rows.length,
      0,
    );
    await q(
      "INSERT INTO source_records(owner_user_id,provider,external_id,title) VALUES($1,'gmail','m1','Private email')",
      [b],
    );
    assert.equal(
      (await q("SELECT 1 FROM source_records WHERE owner_user_id=$1", [a])).rows.length,
      0,
    );

    // Generic optimistic concurrency helper, reused across every shared entity table.
    const feature = (
      await q(
        "INSERT INTO roadmap_features(workspace_id,name) VALUES($1,'Feature X') RETURNING id,version",
        [workspaceA],
      )
    ).rows[0];
    assert.equal(feature.version, 1);
    const query = (sql: string, values: any[]) => db.query<any>(sql, values);
    const v2 = await updateVersioned(query, "roadmap_features", feature.id, 1, {
      name: "Feature X renamed",
    });
    assert.equal(v2, 2);
    await assert.rejects(
      () =>
        updateVersioned(query, "roadmap_features", feature.id, 1, {
          name: "stale write",
        }),
      /stale_target/,
    );
    await assert.rejects(
      () => updateVersioned(query, "app_users" as any, feature.id, 1, { name: "x" }),
      /invalid_entity_table/,
    );
    await assert.rejects(
      () => updateVersioned(query, "roadmap_features", feature.id, 2, {}),
      /invalid_request/,
    );

    // Proposal creation is idempotent per (workspace, idempotency_key).
    await q(
      "INSERT INTO proposals(workspace_id,action_type,target_table,proposed_value,idempotency_key,created_by) VALUES($1,'feature.field_change','roadmap_features','{}','dup',$2)",
      [workspaceA, a],
    );
    await assert.rejects(() =>
      q(
        "INSERT INTO proposals(workspace_id,action_type,target_table,proposed_value,idempotency_key,created_by) VALUES($1,'feature.field_change','roadmap_features','{}','dup',$2)",
        [workspaceA, a],
      ),
    );

    // publish-feature's upsert pattern: re-publishing the same domain feature updates
    // the shadow row in place rather than creating a duplicate.
    const first = (
      await q(
        `INSERT INTO roadmap_features(workspace_id,name,description,domain_feature_owner_id,domain_feature_id)
         VALUES($1,'Offline mode','v1',$2,'F-1')
         ON CONFLICT (domain_feature_owner_id,domain_feature_id)
         DO UPDATE SET name=EXCLUDED.name,description=EXCLUDED.description,version=roadmap_features.version+1
         RETURNING id,version`,
        [workspaceA, a],
      )
    ).rows[0];
    const second = (
      await q(
        `INSERT INTO roadmap_features(workspace_id,name,description,domain_feature_owner_id,domain_feature_id)
         VALUES($1,'Offline mode v2','v2',$2,'F-1')
         ON CONFLICT (domain_feature_owner_id,domain_feature_id)
         DO UPDATE SET name=EXCLUDED.name,description=EXCLUDED.description,version=roadmap_features.version+1
         RETURNING id,version`,
        [workspaceA, a],
      )
    ).rows[0];
    assert.equal(second.id, first.id);
    assert.equal(second.version, 2);
    assert.equal(
      (
        await q("SELECT count(*)::int AS n FROM roadmap_features WHERE domain_feature_id='F-1'")
      ).rows[0].n,
      1,
    );
  } finally {
    await db.close();
  }
});
