"use client";
import { useState } from "react";
import { api } from "./server-client";
import { Modal, useApp } from "./shared";
import { STAGES, now, id, type Feature } from "@/lib/domain";
import { nextMilestone } from "@/lib/delivery";

export function FeatureCheck() {
  const {state,update,notify}=useApp();
  const [busy,setBusy]=useState(false), [result,setResult]=useState<any>(null), [error,setError]=useState("");
  async function run() {
    setBusy(true);setError("");
    try {setResult(await api("feature-check",{}));}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <>
    <button className="btn" disabled={busy} onClick={run}>{busy?"Checking connected sources…":"Check for updates"}</button>
    {error&&<span role="alert">{error}</span>}
    <Modal open={!!result} onClose={()=>setResult(null)} title="Feature update review" description="Review source evidence. Applying changes saves them to Product OS; it does not change external tasks.">
      {result&&<>
        <p>{result.message}</p>
        <p>Checked: {new Date(result.checkedAt).toLocaleString()}</p>
        {result.coverage.map((c:any)=><p key={c.provider}><strong>{c.provider}</strong>: {c.detail}</p>)}
        {result.checks.map((check:any)=>{
          const feature=state.features.find(f=>f.id===check.featureId);
          return feature&&<CheckRow key={check.featureId} check={check} feature={feature} apply={(patch)=>{
            if(JSON.stringify(feature)!==check.baseline){notify("Feature changed since this check. Run checks again.");return;}
            update(s=>({...s,features:s.features.map(f=>f.id===feature.id?{...f,...patch,updatedAt:now()}:f),
              activity:[{id:id("ACT"),featureId:feature.id,title:"Source update reviewed",detail:patch.update||feature.name,date:now(),source:"Product OS"},...s.activity]}));
            setResult((r:any)=>({...r,checks:r.checks.filter((c:any)=>c.featureId!==feature.id)}));
            notify("Reviewed feature update saved.");
          }}/>;
        })}
      </>}
    </Modal>
  </>;
}
function CheckRow({check,feature,apply}:{check:any;feature:Feature;apply:(patch:Partial<Feature>)=>void}) {
  const p=check.proposal;
  const [stage,setStage]=useState(p?.stage||feature.stage);
  const [target,setTarget]=useState(p?.target||feature.target);
  const [latest,setLatest]=useState(p?.update||feature.update);
  const [actions,setActions]=useState<string>((p?.actions||[]).join("\n"));
  return <section style={{borderTop:"1px solid #ccc",padding:"16px 0"}}>
    <h3>{feature.name}</h3>
    {!check.sources.length?<p>No matching evidence in the checked window. Existing values are preserved.</p>:<>
      {check.sources.map((s:any)=><details key={s.id}><summary>{s.provider}: {s.title} — {s.date}</summary>
        <pre style={{whiteSpace:"pre-wrap",maxHeight:240,overflow:"auto"}}>{s.text}</pre>
        {/^https?:\/\//.test(s.url)&&<a href={s.url} target="_blank" rel="noreferrer">Open source</a>}
      </details>)}
      {p&&<p>Suggested changes require your review. {p.evidence.map((e:any)=>e.quote).join(" • ")}</p>}
      <label>Lifecycle stage <select value={stage} onChange={e=>setStage(e.target.value)}>{STAGES.map(s=><option key={s}>{s}</option>)}</select></label>
      <label>Target release <input type="date" value={target} onChange={e=>setTarget(e.target.value)}/></label>
      <label>Latest update <textarea value={latest} onChange={e=>setLatest(e.target.value)}/></label>
      <label>New required actions — one per line <textarea value={actions} onChange={e=>setActions(e.target.value)}/></label>
      <p>Next milestone: {nextMilestone(feature).milestone?.name||nextMilestone(feature).reason}. Manual overrides are preserved.</p>
      {!!p?.completedStepIds?.length&&<p>Applying also confirms completion of: {p.completedStepIds.map((id:string)=>feature.delivery?.milestones.find(m=>m.id===id)?.name).join(", ")}. This recalculates the automatic next milestone.</p>}
      <button className="btn primary" onClick={()=>{
        const at=now(); const completed=new Set<string>(p?.completedStepIds||[]);
        const existing=feature.sourceActions||[];
        const added=actions.split("\n").map(t=>t.trim()).filter(Boolean).filter(t=>!existing.some(a=>a.text.toLowerCase()===t.toLowerCase()));
        apply({stage:stage as Feature["stage"],target,update:latest,
          sourceActions:[...existing,...added.map(text=>({id:id("ACTION"),text,sourceId:check.sources[0].id,url:check.sources[0].url,done:false}))],
          ...(feature.delivery?{delivery:{...feature.delivery,milestones:feature.delivery.milestones.map(m=>completed.has(m.id)&&!m.excluded?{...m,status:"Complete" as const,completedAt:at}:m),
            lifecycleHistory:[...(feature.delivery.lifecycleHistory||[]),...feature.delivery.milestones.filter(m=>completed.has(m.id)&&!m.excluded&&m.status!=="Complete").map(m=>({stepId:m.id,at,action:"Completion confirmed from source review",before:m.status,after:"Complete"}))]}}:{})
        });
      }}>Apply reviewed changes</button>
    </>}
  </section>;
}
