import { NextResponse, type NextRequest } from "next/server";
import { DateTime } from "luxon";
import { z } from "zod";
import { withUser } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { activityForDay, currentActivity, saveSegments } from "@/server/companion/activity";
import { billingStatus } from "@/server/billing/credits";

const Segment = z.object({
  mode: z.enum(["still", "walking", "running", "vehicle", "steps"]),
  startAt: z.number().int(),
  endAt: z.number().int(),
  steps: z.number().min(0).max(100_000),
  distanceM: z.number().min(0).max(500_000),
  maxSpeedKmh: z.number().min(0).max(400),
  startLat: z.number().min(-90).max(90).optional(),
  startLon: z.number().min(-180).max(180).optional(),
  endLat: z.number().min(-90).max(90).optional(),
  endLon: z.number().min(-180).max(180).optional(),
  stepSource: z.enum(["sensor", "native", "gps"]).nullable().optional(),
});
const Body = z.object({ segments: z.array(Segment).min(1).max(40) });

/** POST {segments} — finished stretches of movement from the phone (only accepted when movement tracking is on). */
export const POST = withUser(async (ctx, req: NextRequest) => {
  if (!rateLimit(`act:${ctx.userId}`, 240, 60 * 60_000).ok) return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  if (!(await billingStatus(ctx.userId, ctx.timezone)).activity) return NextResponse.json({ error: "PRO_REQUIRED" }, { status: 402 }); // movement tracking is a Pro feature
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "VALIDATION" }, { status: 400 });
  const r = await saveSegments(
    ctx.userId,
    b.data.segments.map((s) => ({ ...s, startAt: new Date(s.startAt), endAt: new Date(s.endAt) })),
  );
  return NextResponse.json(r, { status: r.ok ? 200 : 409 });
});

/** GET — today's numbers for the settings card. */
export const GET = withUser(async (ctx) => {
  const today = await activityForDay(ctx.userId, ctx.timezone, DateTime.now().setZone(ctx.timezone));
  return NextResponse.json({ today, current: await currentActivity(ctx.userId) });
});
