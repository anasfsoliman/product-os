import test from "node:test";
import assert from "node:assert/strict";
import { STAGES, newFeature } from "../lib/domain.ts";
import { normalizeState } from "../lib/delivery.ts";
import { createSeed } from "../lib/seed.ts";
import { outstandingActions } from "../lib/actions.ts";
test("requested stages retain exact configured sequence",()=>{
 assert.deepEqual([...STAGES],["Idea","Discovery","PRD","Alignment","Estimation","Design","Development","UX Review","QA","UAT","GTM","Ready for release","In Release","Released"]);
});
test("legacy stage migration preserves lifecycle work and is idempotent",()=>{
 const s=createSeed();s.features=[{...newFeature("Wallet",""),stage:"Requirements" as any}];
 const first=normalizeState(s);assert.equal(first.features[0].stage,"PRD");
 assert.deepEqual(first.features[0].delivery?.milestones,s.features[0].delivery?.milestones);
 assert.deepEqual(normalizeState(first),first);
});
test("reviewed source actions count only unfinished items",()=>{
 const s=createSeed();const f=newFeature("Wallet","");
 f.sourceActions=[{id:"action-1",text:"Review wallet scope",sourceId:"gmail:1",url:"",done:false},{id:"action-2",text:"Completed review",sourceId:"gmail:2",url:"",done:true}];
 const actions=outstandingActions(s,f);
 assert.equal(actions.filter(a=>a.key==="action-1").length,1);
 assert.equal(actions.filter(a=>a.key==="action-2").length,0);
});
