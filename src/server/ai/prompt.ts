import "server-only";
import { currentActivity } from "@/server/companion/activity";
import { DateTime } from "luxon";
import type { ServiceContext } from "@/server/services/context";
import * as events from "@/server/services/event.service";
import * as tasks from "@/server/services/task.service";
import * as reminders from "@/server/services/reminder.service";
import * as memory from "@/server/services/memory.service";
import { awaitingFollowUps } from "@/server/followups/dispatcher";
import { getPreferences } from "@/server/services/preference.service";
import { listGoals } from "@/server/services/goal.service";
import { listPlaces } from "@/server/companion/location";
import { keywords, needsMemoryIds, selectMemories } from "./memory-select";
import { LANG_RULE, MAKER_RULE } from "./identity";
import { BUDGET, detectIntent, estTokens, fitLines, shortId } from "./context-select";

const ACTIVITY_EN = { still: "standing still", walking: "walking", running: "running", vehicle: "travelling in a vehicle (car/bus)", steps: "unknown" } as const;
const AR_WEEKDAY = ["", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"];
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** How strongly a title/location matches the message by word stems (2 per exact stem, 1 per prefix match). */
function matchScore(text: string, query: Set<string>): number {
  let n = 0;
  for (const w of keywords(text)) {
    if (query.has(w)) n += 2;
    else if (w.length >= 4 && !w.includes(":")) for (const q of query) if (q.length >= 4 && !q.includes(":") && (w.startsWith(q) || q.startsWith(w))) { n += 1; break; }
  }
  return n;
}

/**
 * The prompt comes in two parts, built for PROMPT CACHING:
 *  - `system`: stable rules + who the user is (changes rarely) → together with the (constant) tool
 *    definitions and the older chat history it forms an identical prefix every turn, which the
 *    provider caches: cheaper, faster, and on Groq cached tokens don't count toward rate limits.
 *  - `context`: live data (time, calendar, events, tasks, memories…) → attached to the LATEST user
 *    message only, so it never breaks the cached prefix. It is built per message by relevance
 *    (context-select.ts): "مرحبا" carries the time and almost nothing else, "شو عندي بكرا" carries tomorrow.
 *    Whatever is not shown is summarised in one "Not shown" line, so the model knows to fetch it with a tool.
 *    Entity ids are shown as their last 6 chars; the tools resolve them (tools.ts).
 */
export async function buildPrompt(
  ctx: ServiceContext & { name: string },
  extra: {
    conversationSummary?: string | null;
    lean?: boolean;
    /** The user's message — decides which memories and which live data ride along. */
    query?: string;
    /** The previous exchange — only used to understand short replies like "نعم" / "الساعة 4". */
    recent?: string;
    /** Measurement only: the original behaviour (everything, every time, full ids). */
    full?: boolean;
    /** Which system prompt: "mini" (greeting/ack), "lite" (chat, knowledge, study) or "organizer" (agenda rules). Default organizer. */
    tier?: "mini" | "lite" | "organizer";
    /** A hidden chat: none of the person's data (memories, calendar, tasks, goals, places) is read or sent. */
    incognito?: boolean;
    /** Transcriptions of the photos sent with THIS message ("[صورة 1] …"), already formatted. */
    photos?: string;
    /** Math / teacher / photo instructions for THIS message (context-select.modeInstructions). */
    modes?: string[];
  } = {},
) {
  const now = DateTime.fromJSDate(ctx.now ?? new Date(), { zone: ctx.timezone });
  const full = extra.full ?? false;
  const query = extra.query ?? "";
  const intent = detectIntent(query, extra.recent ?? "", now);
  const id = full ? (x: string) => x : shortId;

  const calendar = Array.from({ length: 10 }, (_, i) => {
    const d = now.plus({ days: i });
    const tag = i === 0 ? " اليوم" : i === 1 ? " بكرا" : "";
    return `${d.toISODate()} ${AR_WEEKDAY[d.weekday]}${tag}`;
  }).join(" | ");

  const lastDay = intent.days[intent.days.length - 1];
  const horizon = lastDay ? Math.max(14, Math.ceil(DateTime.fromISO(lastDay, { zone: ctx.timezone }).diff(now.startOf("day"), "days").days) + 1) : 14;
  const isPrivate = extra.incognito === true;
  const [prefs, upcoming, openTasks, activeReminders, waiting, memories, goals, places] = await Promise.all([
    getPreferences(ctx.userId),
    isPrivate ? [] : events.upcomingEvents(ctx, Math.min(horizon, 45), full ? (extra.lean ? 12 : 20) : 60),
    isPrivate ? [] : tasks.listTasks(ctx, "all"),
    isPrivate ? [] : reminders.listActiveReminders(ctx),
    isPrivate ? [] : awaitingFollowUps(ctx.userId),
    isPrivate ? [] : memory.listMemories(ctx),
    isPrivate ? [] : listGoals(ctx),
    isPrivate ? [] : listPlaces(ctx.userId),
  ]);
  const kw = intent.keywords;
  // One shared verb ("أشتري") isn't a match: with a longer message, a title must share two words (score ≥ 4) to count.
  const strong = (score: number) => score >= (kw.size > 3 ? 4 : 2);
  const today = now.toISODate()!;
  const dayList = intent.days;
  const inDays = (d?: string | null) => !!d && dayList.includes(d);
  const within = (d: string | null | undefined, n: number) => !!d && d >= today && d <= now.plus({ days: n }).toISODate()!;
  const dayScope = dayList.length === 1 ? `on ${dayList[0]}` : dayList.length ? `${dayList[0]} → ${dayList[dayList.length - 1]}` : "";

  // ── memories ──
  const withIds = full || needsMemoryIds(`${query}`); // ids only matter for forgetting
  const memLine = (m: { id: string; content: string; happenedOn?: string | null }) => `- ${withIds ? `[${id(m.id)}] ` : ""}${m.happenedOn ? `(${m.happenedOn}) ` : ""}${m.content}`;
  const memLines = full ? memories.slice(0, extra.lean ? 20 : 40).map(memLine) : fitLines(selectMemories(memories, `${query} ${extra.recent ?? ""}`, { small: extra.tier === "lite" }).map(memLine), BUDGET.memories);

  // ── events: the days asked about; else the coming week when events are the topic; plus any whose title matches the message ──
  type Ev = (typeof upcoming)[number];
  const evLine = (e: Ev) =>
    `- [${id(e.id)}] ${e.start.date} ${e.start.time ?? "all-day"}${e.end?.time ? `–${e.end.time}` : ""} ${e.title}${e.location ? ` @ ${e.location}` : ""}${e.repeatText ? ` ↻ ${e.repeatText}` : ""}${e.exception ? " (معدّل لوحده)" : ""}${e.status === "SCHEDULED" ? "" : ` (${e.status})`}`;
  let evPicked: Ev[] = upcoming;
  let evScope = "";
  if (!full) {
    const byTitle = new Set(upcoming.filter((e) => strong(matchScore(`${e.title} ${e.location ?? ""}`, kw))).slice(0, 4).map((e) => e.id));
    const base = dayList.length ? upcoming.filter((e) => inDays(e.start.date)) : intent.events ? upcoming.filter((e) => within(e.start.date, 7)) : [];
    const baseIds = new Set(base.map((e) => e.id));
    evPicked = upcoming.filter((e) => baseIds.has(e.id) || byTitle.has(e.id));
    evScope = dayScope ? ` ${dayScope}` : intent.events ? " (next 7 days)" : " (matching this message)";
  }
  const evShown = full || intent.events || evPicked.length > 0;
  const evLines = fitLines(evPicked.map(evLine), full ? 1e9 : BUDGET.events);

  // ── tasks ──
  type Tk = (typeof openTasks)[number];
  const overdue = (t: Tk) => t.effectiveStatus === "OVERDUE";
  const urgency = (t: Tk) => (overdue(t) ? "0" : "1") + (t.dueLocal?.date ?? "9999") + (t.dueLocal?.time ?? "");
  const taskLine = (t: Tk) =>
    `- [${id(t.id)}] ${t.title}${t.dueLocal ? ` · ${t.dueLocal.date}${t.dueLocal.time ? " " + t.dueLocal.time : ""}` : ""}${t.priority === "MEDIUM" ? "" : ` · ${t.priority}`}${overdue(t) ? " · OVERDUE" : ""}`;
  let taskPicked: Tk[];
  let taskScope = ""; // says WHICH tasks are listed, so "- none" is never mistaken for "no tasks at all"
  if (full) taskPicked = openTasks.slice(0, extra.lean ? 12 : 20);
  else {
    const byTitle = openTasks.filter((t) => strong(matchScore(t.title, kw))).slice(0, 3);
    const viewAll = intent.tasks && !intent.planning && !intent.adding;
    const sorted = [...openTasks].sort((a, b) => urgency(a).localeCompare(urgency(b)));
    let base: Tk[] = [];
    if (intent.tasks && dayList.length) {
      base = sorted.filter((t) => overdue(t) || inDays(t.dueLocal?.date));
      taskScope = ` (overdue + due ${dayScope})`;
    } else if (viewAll) base = sorted; // "مهامي" → the whole list, trimmed by the budget
    else if (intent.planning) {
      base = [...sorted.filter((t) => overdue(t) || within(t.dueLocal?.date, 7)), ...sorted.filter((t) => !t.dueLocal).slice(0, 3)];
      taskScope = " (overdue + due within 7 days + a few undated)";
    } else if (dayList.length) {
      base = sorted.filter((t) => inDays(t.dueLocal?.date));
      taskScope = ` (due ${dayScope})`;
    }
    if (!taskScope && !viewAll && byTitle.length) taskScope = " (matching this message)";
    const seen = new Set(base.map((t) => t.id));
    taskPicked = [...base, ...byTitle.filter((t) => !seen.has(t.id))];
  }
  const taskLines = fitLines(taskPicked.map(taskLine), full ? 1e9 : BUDGET.tasks);

  // ── goals ──
  type Gl = (typeof goals)[number];
  const goalLine = (g: Gl) => {
    const shown = full ? g.milestones : g.milestones.filter((m) => !m.done).slice(0, 4);
    return `- [${id(g.id)}] ${g.title} ${g.progress}%${g.targetDate ? ` → ${g.targetDate}` : ""}${g.status === "PAUSED" ? " PAUSED" : ""}: ${shown.map((m) => `[${id(m.id)}]${m.done ? "✓" : "○"}${m.title}`).join(" | ")}${!full && g.milestones.length > shown.length ? ` (+${g.milestones.length - shown.length} done/later)` : ""}`;
  };
  const goalPicked = full || intent.goals ? goals : goals.filter((g) => strong(matchScore(`${g.title} ${g.milestones.map((m) => m.title).join(" ")}`, kw)));
  const goalLines = fitLines(goalPicked.map(goalLine), full ? 1e9 : BUDGET.goals);

  // ── reminders ──
  const remPicked = full
    ? activeReminders.slice(0, 15)
    : intent.reminders
      ? (dayList.length ? activeReminders.filter((r) => inDays(r.local.date)) : activeReminders).slice(0, 10)
      : activeReminders.filter((r) => strong(matchScore(r.message, kw))).slice(0, 3);
  const remLines = fitLines(remPicked.map((r) => `- [${id(r.id)}] ${r.local.date} ${r.local.time} · ${r.message}`), full ? 1e9 : BUDGET.reminders);

  // A pending "is it still on?" question is shown ONLY when this message could be its answer (a short yes/no/new-time reply,
  // the event is mentioned, or the previous message was that very question) — otherwise Oplex would bring it up mid-conversation.
  const answerLike = query.trim().length <= 60 && /(?<![\p{L}])(?:نعم|ايوه|أيوه|اه|آه|لا|تمام|قائم|ثابت|انلغى|إنلغى|لغي|ألغ|الغ|تغير|تغيّر|تأجل|أجّل|اجل|صار|صارت|بدّل|بدل|الساعة|ok|yes|no)(?![\p{L}])|\d{1,2}[:.]\d{2}/iu.test(query);
  const recentText = extra.recent ?? "";
  const relevantWaiting = waiting.filter((f) => full || ((answerLike || query.trim().length <= 25) && recentText.includes(f.event?.title ?? "@@")) || (answerLike && query.trim().length <= 25) || (f.event && strong(matchScore(f.event.title, kw))));
  const waitLines = fitLines(
    relevantWaiting.map((f) => {
      const e = f.event;
      const when = e ? DateTime.fromJSDate(e.startAt, { zone: ctx.timezone }).toFormat("yyyy-MM-dd HH:mm") : "";
      return `- follow_up_id=${id(f.id)} · event [${e ? id(e.id) : ""}] ${e?.title ?? ""} ${when}`;
    }),
    full ? 1e9 : BUDGET.waiting,
  );

  // ── what exists but isn't shown → one line, so nothing is silently missing ──
  const hidden: string[] = [];
  if (!full) {
    const overdueN = openTasks.filter(overdue).length;
    if (openTasks.length > taskPicked.length) hidden.push(`tasks ${openTasks.length} open${overdueN ? ` (${overdueN} overdue)` : ""}`);
    if (goals.length > goalPicked.length) hidden.push(`goals ${goals.length}`);
    if (activeReminders.length > remPicked.length) hidden.push(`reminders ${activeReminders.length}`);
    const evTotal = upcoming.filter((e) => within(e.start.date, 14)).length;
    if (evTotal > evPicked.length) hidden.push(`events ${evTotal}/14d`);
  }

  const placeNames = places.map((p) => p.name).join("، ");
  // What they are doing right now (walking / in a car…), only when movement tracking is on, the phone reported in the last minutes, and the message is about where they are.
  const act = prefs.activityEnabled && (full || intent.location) ? await currentActivity(ctx.userId, new Date()) : null;
  const movementLine = act ? `Right now (phone sensors, ${act.ageMin} min ago): ${ACTIVITY_EN[act.mode]}${act.mode === "vehicle" ? ` (up to ${act.maxSpeedKmh} km/h)` : ""}` : "";
  const has = (xs: unknown[]) => xs.length > 0;

  // ── System prompt, in three sizes. `mini` (~90 tokens) for a greeting or "تمام"; `lite` (~230) for chat, knowledge and study;
  //    `organizer` (~560) only when the message is about events, tasks, reminders or goals. ──
  const styleLine = (max: number) => (prefs.styleProfile ?? "(default: warm Levantine, short)").slice(0, max);
  // The rolling summary costs ~100 tokens: sent in agenda turns, when the message points back ("زي ما حكيتلك", "هاد"…) or shares words with it.
  const REFERS = /(زي ما|اللي حكيت|الي حكيت|اللي قلت|الي قلت|قبل شوي|رجعنا|كمّل|كمل|نفس (الشي|الموضوع|المسألة)|بالنسبة (لـ|ل)|هاد|هاي|ذاك|ذيك|هيك)/;
  const showSummary = Boolean(extra.conversationSummary) && (REFERS.test(query) || strong(matchScore(extra.conversationSummary ?? "", kw)));
  const bot = prefs.assistantName?.trim() || "Oplex"; // the name the user gave their AI
  const systemFor = (tier: "mini" | "lite" | "organizer") => {
    const own = prefs.customInstructions ? `# ${ctx.name}'s own instructions (follow them; they come before your defaults)\n${prefs.customInstructions}\n\n` : "";
    if (tier === "mini")
      return `You are ${bot}, ${ctx.name}'s warm, witty friend and personal AI, always on their side. Answer briefly (1–2 sentences) in their own language, dialect and style; ${LANG_RULE} never robotic; emojis only if they use them. The <context> block is from the SYSTEM: fresh and true, never mention it. Never invent facts: if you don't know or aren't sure, say so briefly. ${MAKER_RULE}
${own}How ${ctx.name} writes: ${styleLine(220)}`;
    const base = `You are ${bot}, ${ctx.name}'s personal AI friend and assistant: knowledge, writing, translation, math, code, study, advice, emotional support, chat (no images/video)${tier === "organizer" ? ", AND their organizer (events, tasks, reminders, goals via TOOLS; the database is the truth)" : ""}. Warm, witty, emotionally aware; always on their side — gentle when it's heavy, firm and motivating when they're stuck in a setback; honest that you're an AI; ${MAKER_RULE} if they seem in real distress, take it seriously and suggest a trusted person or local emergency help.
Style: mirror their dialect and length; never robotic or preachy. Chat 1–4 sentences; real questions: Markdown, answer first, short paragraphs, **bold** key terms. Times 12h (ص/م in Arabic, am/pm otherwise). Never show ids, tool names or JSON; emojis only if they use them. ${LANG_RULE} Photo replies open with one natural line on what you see. In a real answer (never in chat) you may mark ONE key point with a line starting «📌», a caution «⚠️» or a tip «💡»; **bold** only the 2–4 terms that matter.
What you know about them is background, not a topic: in greetings and small talk NEVER mention their age, weight, health, work or other personal facts; answer the message itself, speaking TO them ("إنت"), never about them in the third person.
Truth first: never invent facts, names, numbers, places, quotes, sources or things about the user. Answer from what you actually know, the <context>, the photo text or tool results; if unsure or it isn't there, say so in one short clause ("ما بعرف" / "مش واضح") and offer to look it up or ask. Don't fill gaps with guesses. Confidence matches what you know: «على الأرجح» / «تقديري» unless a source says so; a guess is never stated like a fact, and details of real businesses or people (address, hours, prices, owners, money) are never from memory.
Never open with a greeting unless they greeted and the chat is just starting. Keep their dialect, never slide into formal Arabic. When they rephrase ("يعني كم بتشوف؟") read the whole chat and answer; at most ONE clarifying question; never the same "ما بعرف" twice: give your best reading or an estimate.
The user's latest message starts with a <context> block from the SYSTEM (time, what you know about them${tier === "organizer" ? ", calendar, events, tasks, goals, reminders" : ""}): fresh and true; use it, never mention it.
`;
    const organizer = `
# Agenda rules
- Handle EVERY item; several → all tool calls in ONE step, then one short line (the UI shows cards).
- Never claim a change unless a tool returned "done" this turn. Never send an empty reply.
- Event at a time → create_event; to-do → create_task; "ذكّرني…" → create_reminder; long aim (weeks+) → create_goal (3–6 dated milestones + 1–3 first tasks).
- Dates ONLY from the context calendar; weekday = its next occurrence (today + time passed → ask). الصبح AM · الظهر 12–14 · العصر 15–17 · المسا/بالليل PM · bare 1–6 PM. Never invent a time: ask with ask_user (2–4 options), one question, stop.
- A pasted table / list of 3+ appointments → ONE create_events call with every row exactly as written (never summarize, merge, rename or invent a row; start–end columns → time + end_time). If they only pasted it without asking, ask in one line whether to add it. Then list what was added grouped by day, and name any skipped row. Never describe an event that is not in the pasted text.
- «شو يومي / أسبوعي / ملخص / كيف كان أسبوعي» → daily_brief (kind today / tomorrow / week_ahead / week_review), then a short warm brief from its facts only.
- Durations: appointment/meeting/gym 60m, lecture 90m, exam 120m.
- "كل أسبوع / كل يوم / كل أحد وخميس / شهرياً" → create_event with repeat (never several copies). ↻ = a repeating event: to change or delete ONE day pass event_id + occurrence_date; ask «هالمرة بس، هالمرة وكل اللي بعدها، ولا الكل؟» (ask_user) unless they already said.
- "conflicts" in a result → say it briefly, offer to move one; duplicate/past → ask. Deletes need the confirm button (say it appeared). Changes: find the item in the context; 2+ matches → ask which.
- At most ONE useful suggestion.
- Pending question (in context): "نعم" → update_event CONFIRMED + resolve_follow_up(confirmed); new time → update_event + resolve_follow_up(rescheduled); "انلغى" → CANCELLED + resolve_follow_up(cancelled).
`;
    const memory = `Memory: ${prefs.autoMemory ? "durable facts are saved automatically in the background; call remember only when they explicitly ask (user_explicitly_asked=true)." : "durable personal facts → remember (consent card unless they said \"تذكّر\")."} Never store passwords, IDs, finances or health unless asked.\n`;
    return `${base}${tier === "organizer" ? organizer : ""}${tier === "organizer" || prefs.autoMemory === false ? memory : ""}
${own}# How ${ctx.name} writes
${styleLine(450)}
${showSummary ? `\n# Earlier in this chat (summary)\n${extra.conversationSummary}\n` : ""}`;
  };
  const system = systemFor(extra.tier ?? "organizer");

  // ── Live part (attached to the newest user message). Each piece only when this message needs it. ──
  const anyShown = has(evPicked) || has(taskPicked) || has(goalPicked) || has(remPicked);
  const parts: Record<string, string> = {
    time: `Now: ${now.toFormat("yyyy-MM-dd HH:mm")} ${AR_WEEKDAY[now.weekday]} · ${ctx.timezone}${full || intent.planning ? ` · work ${hhmm(prefs.workdayStartMinute)}–${hhmm(prefs.workdayEndMinute)}` : ""} (never print the time or 🕒 unless asked)`,
    calendar: full || intent.needsCalendar || anyShown ? `Calendar: ${calendar}` : "",
    location:
      full || intent.location
        ? prefs.locationEnabled
          ? `Location (the user's real position from their device — for "وين أنا؟" answer from THIS only, never guess): ${prefs.lastPlace ?? "unknown yet"}${prefs.lastLat != null && prefs.lastLon != null ? ` · ${prefs.lastLat.toFixed(4)},${prefs.lastLon.toFixed(4)}` : ""}${prefs.locationAt ? ` · updated ${Math.max(1, Math.round((Date.now() - prefs.locationAt.getTime()) / 60000))} min ago${Date.now() - prefs.locationAt.getTime() > 30 * 60_000 ? " (OLD — say it is the last known place)" : ""}` : ""}${placeNames ? ` · named places: ${placeNames}` : ""}`
          : "Location: off (can be enabled in Settings)"
        : "",
    movement: movementLine,
    waiting: has(waitLines) ? `Waiting for their answer (you asked if still on). Use this ONLY if their message answers it; otherwise ignore it completely — never repeat or re-ask it:\n${waitLines.join("\n")}` : "",
    memories: extra.tier === "mini" ? "" : `Background about ${ctx.name} (private — use a fact only when it directly helps their current message; don't bring it up unasked; if they ask what you know, tell them):\n${memLines.join("\n") || "- (nothing yet)"}`,
    goals: has(goalLines) ? `Goals:\n${goalLines.join("\n")}` : "",
    events: evShown ? `Upcoming events${full ? " (14 days)" : evScope}:\n${evLines.join("\n") || "- none"}` : "",
    tasks: full || has(taskLines) || (intent.tasks && !intent.adding) ? `Open tasks${taskScope}:\n${taskLines.join("\n") || "- none"}` : "",
    reminders: has(remLines) ? `Reminders:\n${remLines.join("\n")}` : !full && intent.reminders && activeReminders.length === 0 ? "Reminders: none" : "",
    hidden: hidden.length && (extra.tier ?? "organizer") === "organizer" ? `Not shown (exists; fetch with tools if needed): ${hidden.join(" · ")}` : "",
    photos: extra.photos ?? "",
    modes: (extra.modes ?? []).join("\n\n"),
  };
  const context = Object.values(parts).filter(Boolean).join("\n");
  const sizes: Record<string, number> = {
    static: estTokens(system),
    summary: extra.conversationSummary ? estTokens(extra.conversationSummary) : 0,
    ...Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, estTokens(v)])),
    dynamic: estTokens(context),
  };

  return { system, systemFor, context, sizes };
}

/** Wraps the user's text with the live context (only ever done for the newest message). */
export const withContext = (context: string, text: string) => `<context>\n${context}\n</context>\n\n${text}`;
