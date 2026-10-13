import "server-only";

import { env } from "@/lib/env";
import { isMostlyArabic } from "@/lib/speech";
import { logError } from "@/server/admin/errors";
import { groqKey } from "./model";

/**
 * Text → speech with a neural voice (the browser's own voices are the fallback, decided by the caller).
 * Groq: Orpheus (Arabic + English; the org admin accepts each model's terms once in the Groq console). OpenAI: gpt-4o-mini-tts.
 * Other providers have no speech endpoint → null.
 */
export type Voice = "f" | "m";
export type Speech = { ok: true; audio: ArrayBuffer; type: string } | { ok: false; status: number; reason: "NOT_SUPPORTED" | "TERMS" | "RATE_LIMITED" | "FAILED" };

const GROQ = {
  ar: { model: "canopylabs/orpheus-arabic-saudi", f: "noura", m: "fahad" },
  en: { model: "canopylabs/orpheus-v1-english", f: "hannah", m: "daniel" },
} as const;

export const TTS_MAX_CHARS = 200;

export async function synthesize(text: string, voice: Voice): Promise<Speech> {
  const gk = groqKey();
  const useGroq = Boolean(gk);
  const key = gk ?? env.AI_API_KEY;
  if (!key) return { ok: false, status: 503, reason: "NOT_SUPPORTED" };
  let url: string;
  let body: Record<string, unknown>;
  if (useGroq) {
    const v = GROQ[isMostlyArabic(text) ? "ar" : "en"];
    url = "https://api.groq.com/openai/v1/audio/speech";
    body = { model: v.model, voice: v[voice], input: text, response_format: "wav" };
  } else if (env.AI_PROVIDER === "openai") {
    url = "https://api.openai.com/v1/audio/speech";
    body = { model: "gpt-4o-mini-tts", voice: voice === "f" ? "nova" : "onyx", input: text, response_format: "wav" };
  } else return { ok: false, status: 501, reason: "NOT_SUPPORTED" };

  let r: Response;
  try {
    r = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  } catch {
    return { ok: false, status: 502, reason: "FAILED" };
  }
  if (r.ok) return { ok: true, audio: await r.arrayBuffer(), type: r.headers.get("content-type") ?? "audio/wav" };
  const detail = (await r.text().catch(() => "")).slice(0, 300);
  logError({ source: "AI", level: "WARN", message: `voice (tts) answered ${r.status}: ${detail}`, detail: { status: r.status, step: "tts" } });
  if (/terms/i.test(detail)) return { ok: false, status: 503, reason: "TERMS" };
  if (r.status === 429) return { ok: false, status: 429, reason: "RATE_LIMITED" };
  return { ok: false, status: 502, reason: "FAILED" };
}
