import { NextResponse, connection } from "next/server";
import { db } from "@/server/db/client";
import { logError } from "@/server/admin/errors";

/** GET /api/health — liveness + DB connectivity check. */
export async function GET() {
  await connection(); // opt out of prerendering: must hit the DB on every request
  const startedAt = Date.now();
  try {
    await db.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok", db: "up", latencyMs: Date.now() - startedAt });
  } catch (error) {
    logError({ source: "SYSTEM", message: `database check failed: ${(error as Error)?.message ?? error}`, error, detail: { step: "health" } });
    return NextResponse.json({ status: "degraded", db: "down" }, { status: 503 });
  }
}
