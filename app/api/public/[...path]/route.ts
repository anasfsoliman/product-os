import { NextResponse } from "next/server";
import { z } from "zod";
import { handlePublic } from "@/server/public-api";
import { safeError } from "@/server/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function route(
  req: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  try {
    const { path } = await params;
    const url = new URL(req.url);
    const result = await handlePublic(path, url.searchParams);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=120" },
    });
  } catch (error) {
    const message =
      error instanceof z.ZodError ? "invalid_request" : safeError(error);
    return NextResponse.json(
      { error: message },
      {
        status: message === "not_found" ? 404 : 400,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
export { route as GET };
