import { NextResponse } from "next/server";
import { runScheduledSweep } from "@/server/fetch-all";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Vercel Cron calls this with "Authorization: Bearer <CRON_SECRET>" (Vercel's
// own documented convention — see vercel.json's schedule). Any other caller
// (no secret configured, or a mismatched one) is rejected outright; this
// endpoint performs real writes across every connected user and must never be
// reachable by an unauthenticated request.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "configuration_missing" }, { status: 503 });
  if (req.headers.get("authorization") !== "Bearer " + secret)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const summary = await runScheduledSweep();
  return NextResponse.json({ ranForUsers: summary.length, summary });
}
