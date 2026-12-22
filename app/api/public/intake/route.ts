import { NextResponse } from "next/server";
import { z } from "zod";
import { submitIntake } from "@/server/public-intake";
import { safeError } from "@/server/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  try {
    const result = await submitIntake(req);
    return NextResponse.json(result, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message =
      error instanceof z.ZodError ? "invalid_request" : safeError(error);
    return NextResponse.json(
      { error: message },
      {
        status: message === "rate_limited_public" ? 429 : 400,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
