"use client";
import { useEffect, useState } from "react";
export function DemoNetworkAudit() {
  const [requests,setRequests]=useState<string[]>([]);
  useEffect(()=>{
    const read=()=>setRequests(performance.getEntriesByType("resource")
      .filter(e=>["fetch","xmlhttprequest","beacon"].includes((e as PerformanceResourceTiming).initiatorType)||e.name.includes("/api/"))
      .map(e=>e.name));
    const observer=new PerformanceObserver(read);
    observer.observe({type:"resource",buffered:true});read();
    return ()=>observer.disconnect();
  },[]);
  return <span hidden data-testid="demo-network-audit" data-api-requests={JSON.stringify(requests)}/>;
}
