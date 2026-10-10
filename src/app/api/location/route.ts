import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { saveLocation } from "@/server/companion/location";

const Body = z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100_000).optional() });

/** POST {lat, lon} — the browser's latest position (only accepted when the user turned location on). */
export const POST = withUser(async (ctx, req: NextRequest) => {
  if (!rateLimit(`loc:${ctx.userId}`, 20, 60 * 60_000).ok) return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "VALIDATION" }, { status: 400 });
  const r = await saveLocation(ctx.userId, b.data.lat, b.data.lon, new Date(), b.data.accuracy);
  return NextResponse.json(r, { status: r.ok || r.reason === "inaccurate" ? 200 : 409 });
});
