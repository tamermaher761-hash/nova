import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { processDueFollowUps } from "@/server/followups/dispatcher";
import { purgeStaleIncognito } from "@/server/services/conversation.service";
import { logError } from "@/server/admin/errors";
import { purgeOldErrors } from "@/server/admin/errors";
import { rollSeriesFollowUps } from "@/server/followups/planner";

function authorized(req: NextRequest) {
  if (!env.CRON_SECRET) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${env.CRON_SECRET}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

let running = false; // never overlap two ticks in one process

/**
 * POST /api/cron/tick — sends every proactive message that is due.
 * Called every 30s by the built-in ticker (src/instrumentation.ts) or by any
 * external cron in production. Protected by CRON_SECRET.
 */
export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  if (running) return NextResponse.json({ skipped: "busy" });
  running = true;
  try {
    const stats = await processDueFollowUps(new Date(), `tick-${process.pid}`);
    await purgeStaleIncognito().catch(() => undefined); // hidden chats that sat idle are erased
    await rollSeriesFollowUps().catch(() => undefined); // repeating events: plan the next occurrence once one has passed
    await purgeOldErrors().catch(() => undefined); // the error log keeps 30 days (7 once solved)
    if (stats.sent || stats.retried || stats.expired) console.log("[scheduler]", stats);
    return NextResponse.json(stats);
  } catch (e) {
    logError({ source: "SYSTEM", message: `scheduler tick failed: ${(e as Error)?.message ?? e}`, error: e, detail: { step: "tick" } });
    return NextResponse.json({ error: "TICK_FAILED" }, { status: 500 });
  } finally {
    running = false;
  }
}

/** Vercel Cron calls with GET (and the same «Authorization: Bearer $CRON_SECRET» header). */
export const GET = POST;
