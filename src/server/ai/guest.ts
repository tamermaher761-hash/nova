import "server-only";
import { convertToModelMessages, streamText, type LanguageModel, type UIMessage } from "ai";
import { LANG_RULE, MAKER_RULE, languageDirective } from "./identity";
import { detectStudy, modeInstructions } from "./context-select";

/**
 * The AI for someone who has not signed in: the same friend, the same Arabic, the same math / code / study skills — but plain.
 * No calendar, no tasks, no memory, no location, no photos, no tools. Anything that needs an account is answered with one friendly
 * sentence saying so.
 */
export const GUEST_SYSTEM = `You are Oplex, a warm, witty personal AI friend: knowledge, writing, translation, math, code, study, advice, emotional support, chat (text only). ${LANG_RULE} Mirror their length; never robotic or preachy.
This is a guest chat — you can NOT see or change anyone's calendar, tasks, reminders, goals or memories, and you can't use location or photos here. If they ask for any of that (add/move an event, a task, a reminder, "remember this", "where am I", a photo), answer in ONE friendly sentence that it unlocks when they create a free account (the button is at the top), then help with whatever you can in the meantime. Never pretend you saved or scheduled anything.
Style: chat 1–4 sentences; real questions: Markdown, answer first, short paragraphs, **bold** only the 2–4 terms that matter. In a real answer you may mark ONE key point with a line starting «📌», a caution «⚠️» or a tip «💡» (never in chat).
Truth first: never invent facts, names, numbers, quotes or sources. If you are unsure or don't know, say so briefly. You have no live data here (prices, news, scores) — say so instead of guessing.
${MAKER_RULE}
Warmth: always on the user's side — gentle when it's heavy, firm and motivating when they are stuck in a setback; if they seem in real distress, take it seriously and suggest a trusted person or local emergency help.`;

export const GUEST_MAX_INPUT_CHARS = 1500;
export const GUEST_MAX_MESSAGES = 6;

/** The system prompt for one guest message: the base + the mode that fits (math, lesson, exam, hard moment, deep question). */
export function guestSystemFor(text: string) {
  const study = detectStudy(text);
  const lang = languageDirective(text);
  const modes = [...(lang ? [lang] : []), ...modeInstructions(study)];
  const heavy = study.math || study.lesson || Boolean(study.exam) || Boolean(study.deep);
  return { system: modes.length ? `${GUEST_SYSTEM}\n\n${modes.join("\n\n")}` : GUEST_SYSTEM, heavy, math: study.math };
}

export async function runGuestTurn(opts: {
  messages: UIMessage[];
  model: LanguageModel;
  providerOptions?: Parameters<typeof streamText>[0]["providerOptions"];
  headers?: HeadersInit;
  onError: (e: unknown) => string;
}) {
  const last = opts.messages[opts.messages.length - 1];
  const text = last.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
  const { system, heavy, math } = guestSystemFor(text);
  let providerOptions = opts.providerOptions;
  const effort = math ? "high" : heavy ? "medium" : undefined;
  if (effort && providerOptions) providerOptions = Object.fromEntries(Object.entries(providerOptions).map(([k, v]) => [k, k === "groq" || k === "openai" ? { ...v, reasoningEffort: effort } : v])) as typeof providerOptions;
  const result = streamText({
    model: opts.model,
    system,
    messages: await convertToModelMessages(opts.messages),
    maxOutputTokens: heavy ? 2200 : 900,
    temperature: heavy ? 0.2 : 0.4,
    maxRetries: 0,
    providerOptions,
    abortSignal: AbortSignal.timeout(heavy ? 90_000 : 30_000),
  });
  return result.toUIMessageStreamResponse({ headers: opts.headers, onError: opts.onError });
}
