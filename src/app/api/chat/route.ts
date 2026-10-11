import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getUserContext } from "@/server/auth/context";
import { getPreferences } from "@/server/services/preference.service";
import { runChatTurn } from "@/server/ai/agent";
import { AiNotConfiguredError, getChatModel, getProviderOptions, getWebSearchTools } from "@/server/ai/model";
import { CHAT_MODES, detectStudy, withMode } from "@/server/ai/context-select";
import { rateLimit } from "@/server/rate-limit";
import { guard } from "@/server/security/shield";
import { NotFoundError } from "@/server/errors";
import { billingStatus, consumeCredits, refundCredits, type Charge } from "@/server/billing/credits";
import { getSettings } from "@/server/admin/settings";
import { db } from "@/server/db/client";
import { isAdminEmail, messageCost } from "@/server/billing/plans";

const BodySchema = z.object({
  text: z.string().trim().max(2000),
  conversationId: z.string().min(1).max(64),
  imageIds: z.array(z.string().regex(/^[a-f0-9]{24}$/)).max(20).optional(), // photos uploaded via /api/uploads
  regenerate: z.boolean().optional(), // answer the last message again
  mode: z.enum(CHAT_MODES as unknown as [string, ...string[]]).optional(), // picked with a button: deep | live | lesson | exam
  editLast: z.boolean().optional(), // replace the last message (and Oplex's reply to it) with `text`
  model: z.enum(["oplex", "pro"]).optional(), // which Oplex answers: the quick one, or Oplex Pro (deeper thinking, for Pro subscribers)
  voice: z.boolean().optional(), // the message was spoken in voice mode and the answer will be read aloud
  frames: z.array(z.object({ id: z.string().regex(/^[a-f0-9]{24}$/), at: z.number().min(0).max(86_400), of: z.number().min(0.1).max(86_400) })).max(8).optional(), // some of the photos are frames of ONE video (the time of each, and the video's length)
  transcript: z.string().max(6000).optional(), // what was said in that video (speech-to-text, made in the browser's request to /api/transcribe)
});

/** Photos can take a while to read (a few at a time) — allow the long ones. */
export const maxDuration = 300;

/** POST /api/chat  { text } → streamed assistant reply (UI message stream). */
export async function POST(req: NextRequest) {
  const ctx = await getUserContext({ allowSuspended: true });
  if (!ctx) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const [set, account] = await Promise.all([getSettings(), db.user.findUnique({ where: { id: ctx.userId }, select: { suspendedAt: true, email: true } })]);
  if (account?.suspendedAt) return NextResponse.json({ error: "SUSPENDED" }, { status: 403 });
  if (set.maintenance && !isAdminEmail(account?.email)) return NextResponse.json({ error: "MAINTENANCE", message: set.maintenanceMessage }, { status: 503 });

  const shield = await guard(req, { name: "chat-ip", limit: 60, windowMs: 60_000, userId: ctx.userId });
  if (shield) return shield;
  const limit = rateLimit(`chat:${ctx.userId}`, 20, 60_000);
  if (!limit.ok)
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });

  const body = BodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success || (!body.data.text && !body.data.imageIds?.length && !body.data.regenerate)) return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
  const imageIds = [...new Set(body.data.imageIds ?? [])];
  if (imageIds.length && !rateLimit(`chat-img:${ctx.userId}`, 6, 60_000).ok) return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  const text = body.data.text || (imageIds.length === 1 ? "اشرحلي شو بهالصورة" : "اشرحلي شو بهالصور");

  // Credits: a free person has a daily allowance, Pro a big one, bought packs come after it. A message that doesn't fit is not sent to the AI.
  const mode = body.data.mode as (typeof CHAT_MODES)[number] | undefined;
  const study = withMode(detectStudy(text), mode);
  const plan = await billingStatus(ctx.userId, ctx.timezone);
  if (imageIds.length > plan.maxPhotos)
    return NextResponse.json({ error: "PLAN_LIMIT", reason: "photos", max: plan.maxPhotos, plan: plan.plan }, { status: 402 });
  const frames = (body.data.frames ?? []).filter((f, i, all) => imageIds.includes(f.id) && all.findIndex((x) => x.id === f.id) === i);
  const proModel = body.data.model === "pro";
  if (proModel && plan.plan !== "PRO" && !isAdminEmail(account?.email)) return NextResponse.json({ error: "PLAN_LIMIT", reason: "model", plan: plan.plan }, { status: 402 });
  const cost = body.data.regenerate ? 1 : messageCost({ ...study, photos: imageIds.length - frames.length, frames: frames.length, proModel });
  const spent = await consumeCredits(ctx.userId, ctx.timezone, cost);
  if (!spent.ok) return NextResponse.json({ error: "QUOTA", cost, status: spent.status }, { status: 402 });
  const charge: Charge = spent.charge;
  let refunded = false;
  const giveBack = () => {
    if (refunded) return;
    refunded = true;
    void refundCredits(ctx.userId, charge).catch(() => undefined);
  };

  let model;
  try {
    model = getChatModel({ patient: imageIds.length > 0 || body.data.regenerate || study.math || study.lesson || proModel });
  } catch (e) {
    giveBack();
    if (e instanceof AiNotConfiguredError) return NextResponse.json({ error: "AI_NOT_CONFIGURED" }, { status: 503 });
    throw e;
  }

  const prefs = await getPreferences(ctx.userId);
  try {
    return await runChatTurn({ ctx, text, conversationId: body.data.conversationId, imageIds, regenerate: body.data.regenerate, editLast: body.data.editLast, proModel, voice: body.data.voice, frames, transcript: frames.length ? body.data.transcript?.trim() : undefined, model, confirmationMode: prefs.confirmationMode, providerOptions: getProviderOptions(), extraTools: getWebSearchTools(), mode, onFailed: giveBack });
  } catch (e) {
    giveBack();
    if (e instanceof NotFoundError) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
    throw e;
  }
}
