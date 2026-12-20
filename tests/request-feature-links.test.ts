import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

function migrationSql(name: string) {
  return readFileSync(new URL("../db/migrations/" + name, import.meta.url), "utf8");
}

// PRD acceptance criterion: "GIVEN an approved request-to-feature relationship
// WHEN the feature serves several requests or clients THEN each request
// retains its own status and confirmed delivery timeline."
test("many requests can link to one feature without collapsing each request's own status/timeline", async () => {
  const db = new PGlite();
  try {
    await db.exec(migrationSql("001_private_workspace.sql"));
    const q = async (sql: string, values: any[] = []) => db.query<any>(sql, values);
    const a = (
      await q("INSERT INTO app_users(subject,email) VALUES('a','a@test') RETURNING id")
    ).rows[0].id;
    for (const name of ["002_shared_workspace.sql", "003_public_intake.sql"])
      await db.exec(migrationSql(name));
    const ws = (
      await q("SELECT workspace_id FROM workspace_members WHERE user_id=$1", [a])
    ).rows[0].workspace_id;

    const feature = (
      await q("INSERT INTO roadmap_features(workspace_id,name) VALUES($1,'Shared capability') RETURNING id", [ws])
    ).rows[0].id;
    const clientA = (
      await q(
        `INSERT INTO backlog_requests(workspace_id,title,requester_name,requesting_team,category,status,confirmed_delivery_date)
         VALUES($1,'Client A need','Alice','Ops','POS','Planned','2026-04-01') RETURNING id`,
        [ws],
      )
    ).rows[0].id;
    const clientB = (
      await q(
        `INSERT INTO backlog_requests(workspace_id,title,requester_name,requesting_team,category,status)
         VALUES($1,'Client B need','Bob','Ops','POS','Pending timeline') RETURNING id`,
        [ws],
      )
    ).rows[0].id;

    await q("INSERT INTO request_feature_links(request_id,feature_id) VALUES($1,$2)", [clientA, feature]);
    await q("INSERT INTO request_feature_links(request_id,feature_id) VALUES($1,$2)", [clientB, feature]);

    // The same feature can be linked from many requests...
    const links = (
      await q("SELECT request_id FROM request_feature_links WHERE feature_id=$1", [feature])
    ).rows;
    assert.equal(links.length, 2);

    // ...but each request keeps its OWN status/timeline, unaffected by the other.
    await q("UPDATE backlog_requests SET status='Delivered', confirmed_delivery_date='2026-05-01' WHERE id=$1", [
      clientA,
    ]);
    const unaffected = (
      await q("SELECT status, confirmed_delivery_date FROM backlog_requests WHERE id=$1", [clientB])
    ).rows[0];
    assert.equal(unaffected.status, "Pending timeline");
    assert.equal(unaffected.confirmed_delivery_date, null);

    const changed = (
      await q("SELECT status, confirmed_delivery_date FROM backlog_requests WHERE id=$1", [clientA])
    ).rows[0];
    assert.equal(changed.status, "Delivered");
    assert.equal(
      new Date(changed.confirmed_delivery_date).toISOString().slice(0, 10),
      "2026-05-01",
    );

    // A request can also link to several features (the reverse many-to-many).
    const feature2 = (
      await q("INSERT INTO roadmap_features(workspace_id,name) VALUES($1,'Second capability') RETURNING id", [ws])
    ).rows[0].id;
    await q("INSERT INTO request_feature_links(request_id,feature_id) VALUES($1,$2)", [clientA, feature2]);
    assert.equal(
      (await q("SELECT feature_id FROM request_feature_links WHERE request_id=$1", [clientA])).rows.length,
      2,
    );
  } finally {
    await db.close();
  }
});
