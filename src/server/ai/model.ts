import "server-only";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGroq } from "@ai-sdk/groq";
import { APICallError } from "ai";
import type { LanguageModelV4, LanguageModelV4CallOptions } from "@ai-sdk/provider";
import { env } from "@/lib/env";
import { rateLimitWaitMs, sleep } from "./retry";
import { logError } from "@/server/admin/errors";

const DEFAULT_MODEL = {
  google: "gemini-flash-latest",
  openai: "gpt-5.5",
  anthropic: "claude-sonnet-5-5",
  groq: "openai/gpt-oss-120b",
} as const;

/** The Groq key: the main key when Groq is the provider, otherwise the optional extra one (voice + last-resort fallback). */
export const groqKey = () => (env.AI_PROVIDER === "groq" ? env.AI_API_KEY : env.GROQ_API_KEY);

export class AiNotConfiguredError extends Error {
  constructor() {
    super("AI_API_KEY is not set");
    this.name = "AiNotConfiguredError";
  }
}

/**
 * Lean mode is opt-in (AI_LEAN=on) for tiny free-tier budgets: a per-message tool subset and shorter history.
 * It is OFF by default, even on Groq: Groq caches the constant prefix (instructions + ALL tool definitions),
 * cached tokens are cheap and don't count toward rate limits, and a changing tool subset would break that cache.
 * Memory is trimmed by relevance instead (memory-select.ts) — no capability is hidden.
 */
export const isLean = () => env.AI_LEAN === "on";

/** The single place that knows which LLM we use. Swap provider via .env only. */
export function getChatModel(opts: { patient?: boolean } = {}) {
  if (!env.AI_API_KEY) throw new AiNotConfiguredError();
  const id = env.AI_MODEL ?? DEFAULT_MODEL[env.AI_PROVIDER];
  switch (env.AI_PROVIDER) {
    case "google": {
      // «This model is experiencing high demand» (503) is common on Gemini: answer with the next model instead of failing.
      const google = createGoogleGenerativeAI({ apiKey: env.AI_API_KEY });
      const groqKeyValue = env.GROQ_API_KEY;
      const chain = [...[id, ...GOOGLE_FALLBACKS.filter((m) => m !== id)].map((m) => google(m)), ...(groqKeyValue ? ["openai/gpt-oss-120b", "openai/gpt-oss-20b"].map((m) => createGroq({ apiKey: groqKeyValue })(m)) : [])];
      return withFallback(chain, opts.patient ? 20_000 : 0);
    }
    case "openai":
      return createOpenAI({ apiKey: env.AI_API_KEY })(id);
    case "anthropic":
      return createAnthropic({ apiKey: env.AI_API_KEY })(id);
    case "groq": {
      const groq = createGroq({ apiKey: env.AI_API_KEY });
      // Free Groq has a small per-minute token budget PER MODEL. When the main model is
      // rate-limited we answer with the next one instead of making the user wait.
      const chain = [id, ...GROQ_FALLBACKS.filter((m) => m !== id)].map((m) => groq(m));
      return withFallback(chain, opts.patient ? 70_000 : 0);
    }
  }
}

// Groq retired the Llama 3.x models (Aug 2026). Override with AI_FALLBACK_MODELS="a,b".
const GROQ_FALLBACKS = env.AI_FALLBACK_MODELS?.split(",").map((m) => m.trim()).filter(Boolean) ?? ["openai/gpt-oss-20b", "qwen/qwen3.8-27b"];
const GOOGLE_FALLBACKS = env.AI_FALLBACK_MODELS?.split(",").map((m) => m.trim()).filter(Boolean) ?? ["gemini-flash-lite-latest", "gemini-2.5-flash"];
const isReasoningModel = (id: string) => /gpt-oss|qwen3|qwq/.test(id);

/** Strip what a fallback model can't accept (reasoning options, provider-only tools like web search). */
function adapt(options: LanguageModelV4CallOptions, modelId: string): LanguageModelV4CallOptions {
  if (isReasoningModel(modelId) && /gpt-oss/.test(modelId)) return options;
  const restGroq = { ...((options.providerOptions?.groq ?? {}) as Record<string, unknown>) };
  delete restGroq.reasoningEffort;
  delete restGroq.reasoningFormat;
  if (/qwen3|qwq/.test(modelId)) restGroq.reasoningFormat = "hidden"; // never leak <think> text into the chat
  return {
    ...options,
    tools: options.tools?.filter((t) => t.type !== "provider"),
    providerOptions: { ...options.providerOptions, groq: restGroq as never },
  };
}

const isRateLimit = (e: unknown) => APICallError.isInstance(e) && (e.statusCode === 429 || e.statusCode === 413 || e.statusCode === 503);
/** The account can't use this model at all (retired / no access) → skip it from now on. */
const isGone = (e: unknown) =>
  APICallError.isInstance(e) &&
  (e.statusCode === 404 || (e.statusCode === 400 && /model_not_found|decommissioned|does not exist/i.test(e.responseBody ?? e.message)));
const goneModels = new Set<string>();

/**
 * Why the last request couldn't be served (daily / per-minute / too big). When every model in the chain is limited, the
 * error that reaches the chat is a generic stream error — this note lets the UI say what actually happened.
 */
export type LimitNote = { at: number; model: string; kind: "day" | "minute" | "size"; waitMs: number | null };
let lastLimit: LimitNote | null = null;
function noteLimit(e: unknown, model: string, alreadyNoted: boolean) {
  if (!APICallError.isInstance(e) || alreadyNoted) return; // within one request the FIRST model's reason is the informative one (usually the daily cap)
  const text = `${e.message} ${e.responseBody ?? ""}`;
  const kind = /per day|TPD|RPD/i.test(text) ? "day" : e.statusCode === 413 && !/per minute/i.test(text) ? "size" : "minute";
  lastLimit = { at: Date.now(), model, kind, waitMs: rateLimitWaitMs(e) };
}
export const recentLimit = (): LimitNote | null => (lastLimit && Date.now() - lastLimit.at < 90_000 ? lastLimit : null);

/**
 * `patientMs`: for hard questions (math, lessons, photos) a rate-limited primary model is WAITED for (up to this long, once)
 * before falling back to a weaker model — a slower right answer beats a fast sloppy one.
 */
export function withFallback(models: LanguageModelV4[], patientMs = 0): LanguageModelV4 {
  const [primary] = models;
  const tryEach = async <T>(fn: (m: LanguageModelV4) => PromiseLike<T>) => {
    let last: unknown;
    let noted = false;
    const live = models.filter((m) => !goneModels.has(m.modelId));
    for (const m of live.length ? live : models) {
      try {
        try {
          return await fn(m);
        } catch (e) {
          const w = m === primary ? rateLimitWaitMs(e) : null;
          if (!patientMs || w === null || w > patientMs || isGone(e)) throw e;
          logError({ source: "AI", level: "WARN", message: `${m.modelId} rate-limited, waiting ${Math.round(w / 1000)}s instead of using a weaker model`, detail: { model: m.modelId } });
          await sleep(w + 300);
          return await fn(m);
        }
      } catch (e) {
        last = e;
        if (isGone(e)) {
          goneModels.add(m.modelId);
          logError({ source: "AI", level: "WARN", message: `${m.modelId} is not available on this account, skipped`, detail: { model: m.modelId } });
          continue;
        }
        if (!isRateLimit(e)) throw e;
        noteLimit(e, m.modelId, noted);
        noted = true;
        logError({ source: "AI", level: "WARN", message: `${m.modelId} rate-limited, trying the next model: ${String((e as Error)?.message ?? e).slice(0, 220)}`, detail: { model: m.modelId } });
      }
    }
    throw last;
  };
  return {
    specificationVersion: primary.specificationVersion,
    provider: primary.provider,
    modelId: primary.modelId,
    supportedUrls: primary.supportedUrls,
    doGenerate: (o) => tryEach((m) => m.doGenerate(adapt(o, m.modelId))),
    doStream: (o) => tryEach((m) => m.doStream(adapt(o, m.modelId))),
  } as LanguageModelV4;
}

/**
 * The model that reads photos. Groq's chat model (gpt-oss) is text-only, so photos go to a small vision model first
 * (it takes ≤ 3 images per call, hence one photo per request — see vision.ts). Other providers' chat models can see.
 */
export function getVisionModel() {
  if (!env.AI_API_KEY) throw new AiNotConfiguredError();
  if (env.AI_PROVIDER === "groq") {
    const id = env.AI_VISION_MODEL ?? "qwen/qwen3.8-27b";
    return { model: createGroq({ apiKey: env.AI_API_KEY })(id), providerOptions: { groq: { reasoningFormat: "hidden" } } as never };
  }
  return { model: getChatModel(), providerOptions: undefined };
}

/**
 * Speech → text for the sound of a video. Groq and OpenAI have a Whisper model; Google / Anthropic don't (then the video is seen, not heard).
 */
export function getTranscribeModel() {
  if (!env.AI_API_KEY) throw new AiNotConfiguredError();
  const gk = groqKey();
  if (gk) return createGroq({ apiKey: gk }).transcription(env.AI_TRANSCRIBE_MODEL ?? "whisper-large-v3-turbo");
  if (env.AI_PROVIDER === "openai") return createOpenAI({ apiKey: env.AI_API_KEY }).transcription(env.AI_TRANSCRIBE_MODEL ?? "whisper-1");
  return null;
}

/** Voice mode: short sentences, so the most accurate Whisper is worth its extra second (Groq: whisper-large-v3 unless a model is set). */
export function getVoiceTranscribeModel() {
  const gk = groqKey();
  if (gk && !env.AI_TRANSCRIBE_MODEL) return createGroq({ apiKey: gk }).transcription("whisper-large-v3");
  return null;
}

/**
 * Background learning (memories, style, summaries) runs on a small, separate model so it
 * never eats the main chat model's per-minute budget.
 */
export function getLearnModel() {
  if (!env.AI_API_KEY) throw new AiNotConfiguredError();
  if (env.AI_PROVIDER === "groq") {
    const groq = createGroq({ apiKey: env.AI_API_KEY });
    const ids = [...new Set([env.LEARN_MODEL ?? "qwen/qwen3.8-27b", "openai/gpt-oss-20b"])];
    return withFallback(ids.map((m) => groq(m)));
  }
  return getChatModel();
}

/**
 * Extra "think harder" options for reasoning-capable models. Reasoning stays
 * hidden from the user; it only improves tool choice and date handling.
 */
export function getProviderOptions(): Record<string, Record<string, string | boolean>> | undefined {
  const id = env.AI_MODEL ?? DEFAULT_MODEL[env.AI_PROVIDER];
  if (env.AI_PROVIDER === "groq" && /gpt-oss|qwen3|qwq/.test(id))
    return { groq: { reasoningEffort: env.AI_REASONING, reasoningFormat: "hidden", parallelToolCalls: true } };
  if (env.AI_PROVIDER === "openai") return { openai: { reasoningEffort: env.AI_REASONING } };
  // Gemini "thinks" before it answers, which is most of its delay. Low (the default) = no thinking: a first word in about a second.
  if (env.AI_PROVIDER === "google") return { google: { thinkingConfig: { thinkingBudget: { low: 0, medium: 1024, high: 4096 }[env.AI_REASONING], includeThoughts: false } } } as never;
  return undefined;
}

/**
 * Live web search. Groq runs it server-side for gpt-oss models (provider-executed tool).
 * If the provider ever rejects it, we switch it off for this process and carry on without.
 */
let webSearchBroken = false;
export function markWebSearchUnavailable() {
  webSearchBroken = true;
}
export function getWebSearchTools() {
  const id = env.AI_MODEL ?? DEFAULT_MODEL[env.AI_PROVIDER];
  if (webSearchBroken || env.WEB_SEARCH === "off" || !env.AI_API_KEY) return undefined;
  if (env.AI_PROVIDER === "groq" && /gpt-oss/.test(id)) return { browser_search: createGroq({ apiKey: env.AI_API_KEY }).tools.browserSearch({}) };
  return undefined;
}
