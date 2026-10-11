import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/server/http";
import { guard, throttle } from "@/server/security/shield";
import { synthesize, TTS_MAX_CHARS } from "@/server/ai/tts";

const Body = z.object({ text: z.string().trim().min(1).max(TTS_MAX_CHARS), voice: z.enum(["f", "m"]).default("f") });

/** POST /api/speak { text, voice } → audio/wav. The voice of voice mode. 503 = no neural voice here → the browser reads it instead. */
export const maxDuration = 30;
export const POST = withUser(async (ctx, req: NextRequest) => {
  const shield = await guard(req, { name: "speak-ip", limit: 90, windowMs: 60_000, userId: ctx.userId });
  if (shield) return shield;
  const day = await throttle(`speak:${ctx.userId}`, 1500, 24 * 3600_000); // pieces per day
  if (!day.ok) return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "VALIDATION" }, { status: 400 });
  const r = await synthesize(body.data.text, body.data.voice);
  if (!r.ok) return NextResponse.json({ error: r.reason }, { status: r.status });
  return new Response(r.audio, { headers: { "content-type": r.type, "cache-control": "private, no-store" } });
});
