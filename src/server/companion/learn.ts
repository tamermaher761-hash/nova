import "server-only";
import { generateText, type LanguageModel } from "ai";
import { DateTime } from "luxon";
import { db } from "@/server/db/client";
import * as memory from "@/server/services/memory.service";
import type { ServiceContext } from "@/server/services/context";
import { rankByRelevance } from "@/server/ai/memory-select";
import { estTokens } from "@/server/ai/context-select";
import { recordLlmCall, type UsageKind } from "@/server/ai/usage";
import { logError } from "@/server/admin/errors";

/**
 * Oplex learns in the background, after the reply is already on screen:
 *  1. durable facts about the user → long-term memory (when auto-memory is on),
 *  2. how the user writes → a short style profile Oplex mirrors,
 *  3. older chat → a rolling summary, so nothing said is "forgotten" when it scrolls out of the window.
 * Each step is best-effort: failures are logged and never reach the user.
 */

const running = new Set<string>(); // one learning pass per user at a time
const STYLE_EVERY = 12; // user messages between style refreshes
/** The chat window = messages after the summary. When it reaches FOLD_AT, all but the newest KEEP fold in. */
export const FOLD_AT = 12;
export const KEEP_AFTER_FOLD = 6;
/** Early fold: a window of ≥ FOLD_MIN_HEAVY messages that weighs more than FOLD_TOKENS; the kept tail weighs ≤ KEEP_TOKENS. */
const FOLD_MIN_HEAVY = 8;
const FOLD_TOKENS = 1800;
const KEEP_TOKENS = 700;
/** Memory extraction runs on a BATCH of messages (one cheap call per few messages, not per message)… */
const MEMORY_BATCH = 4;
/**
 * …or right away when a message clearly says something about the user's life (a plain regex — no LLM needed to notice it).
 * Bare "أنا"/"عندي" are NOT cues: "عندي موعد…" is an event, not a fact about the person.
 */
export const PERSONAL_CUE = /(اسمي|بحب|بحبش|ما بحب|بكره|بشتغل|شغلي|مهنتي|بدرس|دراستي|تخصصي|ساكن|بسكن|عمري|عيد ميلاد|ميلاد|أخوي|اخوي|أختي|اختي|امي|أمي|ابوي|أبوي|بابا|ماما|صاحبي|صاحبتي|خطيبت|مرتي|جوزي|ولادي|هدفي|حلمي|دايماً|دايما|كل يوم|كل أسبوع|بفضّل|بفضل|تذكّر|تذكر|my name|i love|i hate|i work|i study|i live|i'm from|my birthday)/i;
/** Greetings / acks / small talk teach nothing. */
export const TRIVIAL = /^(مرحبا|مرحبًا|اهلا|أهلا|هلا|هاي|تمام|شكرا|شكراً|يسلمو|آه|اه|اها|أها|اوك|أوكي|ok|okay|thanks|thx|hi|hello|حلو|ماشي|طيب|لا|نعم|ايوه|أيوه|اي|شو الاخبار|شو الأخبار|كيفك|شو في|شو الجديد)[\s!.؟?،,]*$/i;
/** Organizer commands carry events/tasks, not durable facts — unless a personal cue appears. */
const COMMAND = /^(ضيف|أضف|اضف|احذف|امسح|الغ|ألغ|غيّر|غير|أجّل|اجل|ذكّرني|ذكرني|حط|احجز|شو عندي|متى|وين|add|delete|remind|cancel|move|what)/i;
export const worthMining = (t: string) => PERSONAL_CUE.test(t) || (t.trim().length >= 12 && !TRIVIAL.test(t.trim()) && !COMMAND.test(t.trim()));
const pendingFacts = new Map<string, string[]>(); // userId → user messages not yet mined for memories

/** Pull the first JSON value out of a model reply (models sometimes wrap it in prose or ```json). */
export function parseJson<T>(text: string): T | null {
  const m = text.match(/```(?:json)?\s*([\s\S]*?)```/) ?? text.match(/(\[[\s\S]*\]|\{[\s\S]*\})/);
  try {
    return JSON.parse((m ? m[1] : text).trim()) as T;
  } catch {
    return null;
  }
}

// Things Oplex must never store automatically, whatever the model proposes.
const SENSITIVE = /(كلمة\s?(السر|المرور)|باسورد|password|رقم\s?(البطاقة|الحساب|الهوية|الجواز)|iban|فيزا|visa|cvv|راتب|معاش|دين|ديون|مرض|تشخيص|دواء|أدوية|علاج نفسي|اكتئاب|انتحار|إيذاء)/i;

type LearnOpts = { ctx: ServiceContext; conversationId: string; model: LanguageModel; userText: string; replyText: string; /** Links these background requests to the chat turn in the [usage] log. */ turnId?: string };

/** generateText + token accounting (counts only — never message content). */
async function ask(opts: LearnOpts, kind: UsageKind, params: { system: string; prompt: string }) {
  const t = Date.now();
  const r = await generateText({ model: opts.model, maxRetries: 0, ...params });
  recordLlmCall({
    userId: opts.ctx.userId,
    turnId: opts.turnId ?? "background",
    kind,
    model: r.response?.modelId ?? (typeof opts.model === "string" ? opts.model : opts.model.modelId),
    usage: r.usage,
    latencyMs: Date.now() - t,
  });
  return r.text;
}

export async function learnAfterTurn(opts: LearnOpts) {
  const { ctx } = opts;
  const pending = pendingFacts.get(ctx.userId) ?? [];
  if (worthMining(opts.userText)) pending.push(opts.userText.slice(0, 800)); // greetings, acks and pure commands teach nothing
  pendingFacts.set(ctx.userId, pending.slice(-8));
  if (running.has(ctx.userId)) return;
  running.add(ctx.userId);
  try {
    const prefs = await db.userPreference.findUnique({ where: { userId: ctx.userId } });
    if (!prefs) return;
    const batch = pendingFacts.get(ctx.userId) ?? [];
    if (prefs.autoMemory && prefs.memoryEnabled && batch.length && (batch.length >= MEMORY_BATCH || PERSONAL_CUE.test(opts.userText))) {
      pendingFacts.set(ctx.userId, []);
      await extractMemories(opts, batch).catch((e) => logError({ source: "AI", level: "WARN", message: `memory extraction failed: ${e?.message ?? e}`, detail: { step: "learn" } }));
    }
    await refreshStyle(opts, prefs.styleUpdatedAt).catch((e) => logError({ source: "AI", level: "WARN", message: `style profile failed: ${e?.message ?? e}`, detail: { step: "learn" } }));
    await foldSummary(opts).catch((e) => logError({ source: "AI", level: "WARN", message: `summary failed: ${e?.message ?? e}`, detail: { step: "learn" } }));
  } finally {
    running.delete(ctx.userId);
  }
}

async function extractMemories(opts: LearnOpts, userMessages: string[]) {
  const { ctx } = opts;
  const known = await memory.listMemories(ctx);
  // The model only needs the known facts that could duplicate something new; exact-text dedup below still uses the full list.
  const related = rankByRelevance(known, userMessages.join(" ")).filter((r) => r.score > 0).sort((a, b) => b.score - a.score).slice(0, 25).map((r) => r.item);
  const text = await ask(opts, "memory_extraction", {
    system:
      "You extract DURABLE personal facts about the user from their recent chat messages, for a personal assistant's long-term memory. " +
      "Only things that stay true for weeks or more: preferences, routines, relationships (names + relation), work/study, goals, likes/dislikes, important life facts, how they like to be helped. " +
      "NOT one-off plans, events, tasks or reminders. NEVER passwords, card/ID/account numbers, salary/debts, health conditions or medication, or anything about self-harm. " +
      "ALSO moments worth remembering later, as category EPISODE: something that happened to them, or that a named person said / did / told them (a promise, news, advice, a decision), " +
      'with "person" (the name or relation, e.g. "أحمد", "ستي") and "when" (YYYY-MM-DD; use today when they say it just happened, work out «أمس» / «الأسبوع الماضي» from today; null if unknown). Only if it is specific and would matter in a month. ' +
      "Skip anything already known. Write each fact as one short sentence in the user's dialect, third person, including the person's name. " +
      'Return ONLY JSON: [{"content": "...", "category": "PREFERENCE|ROUTINE|FACT|GOAL|RELATIONSHIP|EPISODE|OTHER", "person": string|null, "when": "YYYY-MM-DD"|null}] — or [] if nothing new.',
    prompt: `Today is ${DateTime.fromJSDate(ctx.now ?? new Date(), { zone: ctx.timezone }).toFormat("yyyy-MM-dd")}.\nAlready known (related only):\n${related.map((m) => `- ${m.content}`).join("\n") || "- (nothing related)"}\n\nUser's recent messages:\n${userMessages.map((t) => `- ${t}`).join("\n")}`,
  });
  const facts = parseJson<{ content?: string; category?: string; person?: string | null; when?: string | null }[]>(text);
  if (!Array.isArray(facts)) return;
  const have = new Set(known.map((m) => m.content.trim()));
  for (const f of facts.slice(0, 3)) {
    const c = f.content?.trim();
    if (!c || c.length < 4 || c.length > 300 || have.has(c) || SENSITIVE.test(c)) continue;
    const category = (memory.MEMORY_CATEGORIES as readonly string[]).includes(f.category ?? "") ? f.category : "OTHER";
    const when = /^\d{4}-\d{2}-\d{2}$/.test(f.when ?? "") ? f.when : null;
    await memory.saveMemory({ ...ctx, actor: "AI" }, { content: c, category, reason: "تعلّمتها من محادثتنا تلقائياً", person: typeof f.person === "string" ? f.person.slice(0, 60) : null, happenedOn: category === "EPISODE" ? when : null });
    console.log("[learn] remembered:", c);
  }
}

async function refreshStyle(opts: LearnOpts, since: Date | null) {
  const { ctx } = opts;
  const newMsgs = await db.message.count({ where: { userId: ctx.userId, role: "USER", conversation: { incognito: false }, ...(since ? { createdAt: { gt: since } } : {}) } });
  if (newMsgs < (since ? STYLE_EVERY : 6)) return;
  const sample = await db.message.findMany({ where: { userId: ctx.userId, role: "USER", conversation: { incognito: false } }, orderBy: { createdAt: "desc" }, take: 40, select: { content: true } });
  const text = await ask(opts, "style_profile", {
    system:
      "Describe HOW this person writes so an assistant can mirror it. Cover: language/dialect, typical length, formality, humor, emoji use, punctuation, recurring words or expressions, what tone they seem to like back. " +
      "Arabic, max 6 short bullet lines, no judgement, no personal facts, no psychology.",
    prompt: sample
      .reverse()
      .map((m) => `- ${m.content.slice(0, 200)}`)
      .join("\n"),
  });
  const profile = text.trim().slice(0, 700);
  if (profile) await db.userPreference.update({ where: { userId: ctx.userId }, data: { styleProfile: profile, styleUpdatedAt: new Date() } });
}

async function foldSummary(opts: LearnOpts) {
  const { ctx, conversationId } = opts;
  const conv = await db.conversation.findFirst({ where: { id: conversationId, userId: ctx.userId } });
  if (!conv) return;
  const window = await db.message.findMany({
    where: { conversationId, ...(conv.summarizedUntil ? { createdAt: { gt: conv.summarizedUntil } } : {}) },
    orderBy: { createdAt: "asc" },
    take: 80,
    select: { role: true, content: true, parts: true, createdAt: true },
  });
  // Fold when the window is long (count) OR heavy (tokens: tool cards, essays) — whichever comes first. Folding is the ONLY
  // moment the history window moves, so the cached prefix stays identical turn after turn in between.
  const weight = (m: (typeof window)[number]) => estTokens(m.parts ? JSON.stringify(m.parts) : m.content);
  const heavy = window.length >= FOLD_MIN_HEAVY && window.reduce((n, m) => n + weight(m), 0) > FOLD_TOKENS;
  if (window.length < FOLD_AT && !heavy) return;
  // Keep the newest few messages verbatim — fewer when they are big (≤ KEEP_TOKENS), never fewer than 4.
  let keep = 0;
  for (let used = 0, i = window.length - 1; i >= 0 && keep < KEEP_AFTER_FOLD; i--, keep++) {
    used += weight(window[i]);
    if (used > KEEP_TOKENS && keep >= 4) break;
  }
  const older = window.slice(0, window.length - keep);
  const text = await ask(opts, "summary_fold", {
    system:
      "Update the running summary of a long chat between a user and their assistant Oplex. Keep what matters later: decisions, plans, open questions, promises Oplex made, the user's situation and feelings at the time (briefly), names and dates. " +
      "Drop small talk. Do NOT restate lasting personal facts (job, likes, family, routines): the assistant keeps those in long-term memory — summarize only what happened in THIS chat. Do NOT list events, tasks or reminders (the database has them) — only decisions, reasons and open threads about them. Merge with the current summary and drop what is stale or resolved. Arabic, dense bullets, max 650 characters. Return ONLY the new full summary.",
    prompt: `Current summary:\n${conv.summary ?? "(empty)"}\n\nNew older messages:\n${older.map((m) => `[${m.createdAt.toISOString().slice(0, 10)}] ${m.role === "USER" ? "المستخدم" : "Oplex"}: ${m.content.slice(0, 400)}`).join("\n")}`,
  });
  const summary = text.trim().slice(0, 800);
  if (summary) await db.conversation.update({ where: { id: conv.id }, data: { summary, summarizedUntil: older[older.length - 1].createdAt } });
}
