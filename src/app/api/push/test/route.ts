import { NextResponse } from "next/server";
import { withUser } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { sendPush } from "@/server/push/push";

/** POST → a test notification to all of the user's devices. */
export const POST = withUser(async (ctx) => {
  if (!rateLimit(`push-test:${ctx.userId}`, 5, 60_000).ok) return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  const r = await sendPush(ctx.userId, { title: "Oplex 🔔", body: "تمام! هيك رح توصلك تذكيراتي حتى لو التطبيق مسكّر.", url: "/dashboard", tag: "test" });
  return NextResponse.json(r);
});
