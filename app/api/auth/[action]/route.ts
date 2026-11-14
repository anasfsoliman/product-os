import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { loginStart, loginFinish, sameOrigin, cookieName } from "@/server/auth";
import { db } from "@/server/db";
import { digest } from "@/server/crypto";
import { ProviderError } from "@/server/http";
import { randomUUID } from "node:crypto";
import { origin } from "@/server/config";
export const runtime = "nodejs";
export async function GET(
  req: Request,
  { params }: { params: Promise<{ action: string }> },
) {
  try {
    const { action } = await params;
    if (action === "start") return NextResponse.redirect(await loginStart());
    if (action === "callback") {
      await loginFinish(new URL(req.url));
      return NextResponse.redirect(origin());
    }
    return new Response(null, { status: 404 });
  } catch (error) {
    const reference = randomUUID();
    const known = ["login_session_missing", "login_session_expired", "login_account_not_allowed", "login_identity_invalid", "configuration_missing", "encryption_key_missing", "connection_approval_required"];
    const reason = error instanceof ProviderError && error.provider === "google"
      ? "google_token_exchange_failed"
      : error instanceof Error && known.includes(error.message) ? error.message : "login_failed";
    console.error(JSON.stringify({ event: "login_failed", reference, reason,
      providerStatus: error instanceof ProviderError ? error.status : undefined }));
    const target = new URL("/sign-in", origin());
    target.searchParams.set("error", reason);
    target.searchParams.set("reference", reference);
    return NextResponse.redirect(target);
  }
}
export async function POST(
  req: Request,
  { params }: { params: Promise<{ action: string }> },
) {
  try {
    sameOrigin(req);
    if ((await params).action !== "logout")
      return new Response(null, { status: 404 });
    const jar = await cookies();
    const token = jar.get(cookieName)?.value;
    if (token)
      await db().query("DELETE FROM sessions WHERE token_hash=$1", [
        digest(token),
      ]);
    jar.delete(cookieName);
    return NextResponse.redirect(origin() + "/sign-in", 303);
  } catch {
    return new Response("Forbidden", { status: 403 });
  }
}
