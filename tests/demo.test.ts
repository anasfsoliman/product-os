import test from "node:test";
import assert from "node:assert/strict";
import { demoSeed, isDemoPath, DEMO_STORAGE } from "../lib/demo.ts";
test("demo has a separate storage namespace and exact route boundary",()=>{
 assert.equal(DEMO_STORAGE,"product-os:public-demo:v1");
 assert.ok(isDemoPath("/demo")); assert.ok(isDemoPath("/demo/"));
 assert.equal(isDemoPath("/demographic"),false);
});
test("reset supplies independent fictional state",()=>{
 const a=demoSeed(),b=demoSeed();
 a.features[0].name="Edited"; assert.notEqual(b.features[0].name,"Edited");
 assert.equal(b.settings.name,"Alex Demo");
 assert.ok(b.features.every(f=>f.sources.every(s=>s.synthetic===true)));
});
