import { NextResponse, connection } from "next/server";
import { db } from "@/server/db/client";

/** GET /api/health — liveness + DB connectivity check. */
export async function GET() {
  await connection(); // opt out of prerendering: must hit the DB on every request
  const startedAt = Date.now();
  try {
    await db.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok", db: "up", latencyMs: Date.now() - startedAt });
  } catch (error) {
    console.error("[health] database check failed", error);
    return NextResponse.json({ status: "degraded", db: "down" }, { status: 503 });
  }
}
