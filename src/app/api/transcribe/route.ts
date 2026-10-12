import { NextResponse, type NextRequest } from "next/server";
import { experimental_transcribe as transcribe } from "ai";
import { withUser } from "@/server/http";
import { guard, throttle, recordEvent } from "@/server/security/shield";
import { clientIp } from "@/server/security/ip";
import { AiNotConfiguredError, getTranscribeModel, getVoiceTranscribeModel } from "@/server/ai/model";
import { logError } from "@/server/admin/errors";

/** Whisper invents these when it is given silence or music. */
const PHANTOM = /^\W*(thank you(?: for watching)?|thanks for watching|bye|you|subtitles? by .*|amara\.org.*|شكرا للمشاهدة|شكراً للمشاهدة|اشتركوا في القناة|ترجمة نانسي قنقر|ترجمة .*|♪+)\W*$/i;
/** In voice mode a person really does say «thank you» or «bye»: only the subtitle-credit hallucinations are dropped. */
const PHANTOM_VOICE = /^\W*(thanks for watching|subtitles? by .*|amara\.org.*|شكرا للمشاهدة|شكراً للمشاهدة|اشتركوا في القناة|ترجمة نانسي قنقر|♪+)\W*$/i;
const MAX_BYTES = 3_800_000; // a 90-second piece is ≈ 2.9 MB; hosts like Vercel refuse bodies over 4.5 MB

/** POST /api/transcribe (multipart "file" = a 16-bit WAV) → { text }. Used for the sound of a video the person attached. */
export const maxDuration = 60;
export const POST = withUser(async (ctx, req: NextRequest) => {
  const shield = await guard(req, { name: "transcribe-ip", limit: 30, windowMs: 60_000, userId: ctx.userId });
  if (shield) return shield;
  const form = await req.formData().catch(() => null);
  const voice = form?.get("voice") === "1"; // a spoken message of voice mode (short, many) rather than a piece of a video's sound
  const lang = String(form?.get("lang") ?? "");
  const day = voice ? await throttle(`transcribe-voice:${ctx.userId}`, 1500, 24 * 3600_000) : await throttle(`transcribe:${ctx.userId}`, 60, 24 * 3600_000); // pieces per day
  if (!day.ok) return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "VALIDATION" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "TOO_LARGE" }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const tag = (o: number, s: string) => [...s].every((c, i) => bytes[o + i] === c.charCodeAt(0));
  if (bytes.length < 1000 || !tag(0, "RIFF") || !tag(8, "WAVE")) {
    await recordEvent("upload_rejected", { ip: clientIp(req.headers), userId: ctx.userId, detail: "transcribe: not a WAV" });
    return NextResponse.json({ error: "NOT_AUDIO" }, { status: 415 });
  }

  let model;
  try {
    model = getTranscribeModel();
  } catch (e) {
    if (e instanceof AiNotConfiguredError) return NextResponse.json({ error: "AI_NOT_CONFIGURED" }, { status: 503 });
    throw e;
  }
  if (!model) return NextResponse.json({ error: "NOT_SUPPORTED" }, { status: 501 });
  try {
    const vocab = lang === "en" ? "A casual conversation with a personal assistant named Oplex." : "محادثة عادية بالعربي، لهجة أردنية أو شامية، مع مساعد شخصي اسمه Oplex (أوبلكس). مواعيد، مهام، تذكيرات، دراسة.";
    const hint = { ...(/^(ar|en)$/.test(lang) ? { language: lang } : {}), ...(voice ? { prompt: vocab } : {}) }; // «auto» language when not given
    const r = await transcribe({ model: voice ? (getVoiceTranscribeModel() ?? model) : model, audio: bytes, maxRetries: 1, abortSignal: AbortSignal.timeout(45_000), ...(Object.keys(hint).length ? { providerOptions: { groq: hint, openai: hint } } : {}) });
    const text = r.text.replace(/\s+/g, " ").trim();
    const junk = voice ? text.length < 2 || PHANTOM_VOICE.test(text) : !text || text.length < 6 || PHANTOM.test(text);
    return NextResponse.json({ text: junk ? "" : text.slice(0, 5000) });
  } catch (e) {
    logError({ source: "AI", message: `speech-to-text failed: ${(e as Error)?.message ?? e}`, error: e, userId: ctx.userId, detail: { step: "transcribe" } });
    return NextResponse.json({ error: "FAILED" }, { status: 502 });
  }
});
