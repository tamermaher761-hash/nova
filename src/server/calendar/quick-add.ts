import "server-only";
import { DateTime } from "luxon";
import { generateText, type LanguageModel } from "ai";
import type { ServiceContext } from "@/server/services/context";
import { clock } from "@/server/services/context";
import { createEvent, type EventDTO } from "@/server/services/event.service";
import { normalizeRepeat, type Repeat } from "@/lib/recurrence";
import { parseJson } from "@/server/companion/learn";
import { checkSlot, type SlotCheck } from "./smart";
import { logError } from "@/server/admin/errors";

/**
 * «محاضرة فيزياء كل أحد وخميس الساعة 10 لساعتين» typed into one box → an event. A small model reads the sentence into a fixed shape;
 * everything it says is then checked by the same rules as any other event (dates, repeat, clashes), and what it cannot tell
 * (no day, no title) is asked back instead of guessed.
 */
export type QuickAddResult =
  | ({ status: "created"; event: EventDTO } & SlotCheck)
  | { status: "needs_info"; message: string }
  | { status: "error"; message: string };

const AR_WEEKDAY = ["", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"];

type Read = {
  title?: string;
  date?: string | null;
  time?: string | null;
  end_time?: string | null;
  duration_minutes?: number | null;
  location?: string | null;
  repeat?: Partial<Repeat> & { days?: Repeat["byDay"] } | null;
  reminders?: number[] | null;
  missing?: string | null;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function quickAddEvent(ctx: ServiceContext, text: string, o: { model?: LanguageModel } = {}): Promise<QuickAddResult> {
  const sentence = text.replace(/\s+/g, " ").trim().slice(0, 300);
  if (sentence.length < 3) return { status: "needs_info", message: "اكتب الموعد: شو هو ومتى؟" };
  const now = DateTime.fromJSDate(clock(ctx), { zone: ctx.timezone });
  const calendar = Array.from({ length: 14 }, (_, i) => {
    const d = now.plus({ days: i });
    return `${d.toISODate()} ${AR_WEEKDAY[d.weekday]}${i === 0 ? " (اليوم)" : i === 1 ? " (بكرا)" : ""}`;
  }).join("\n");

  let read: Read | null;
  try {
    const model = o.model ?? (await import("@/server/ai/model")).getLearnModel();
    const r = await generateText({
      model,
      maxRetries: 1,
      system:
        "You turn ONE sentence (Arabic dialect or English) into a calendar event. Answer ONLY with JSON, nothing else:\n" +
        '{"title": string, "date": "YYYY-MM-DD"|null, "time": "HH:mm"|null, "end_time": "HH:mm"|null, "duration_minutes": number|null, "location": string|null, ' +
        '"repeat": {"freq":"DAILY|WEEKLY|MONTHLY|YEARLY","interval":number,"days":["MO","TU","WE","TH","FR","SA","SU"],"count":number|null,"until":"YYYY-MM-DD"|null}|null, "reminders": [minutes before]|null, "missing": string|null}\n' +
        "Rules: the date comes ONLY from this calendar (a weekday = its nearest day here; «بكرا» = tomorrow; today only if the time has not passed). " +
        "12h → 24h (الصبح AM, العصر/المسا/بالليل PM; a bare 1–6 is PM). time=null means all-day. «كل X» / «يومياً» / «شهرياً» → repeat (never several events). " +
        "«لساعتين» = 120, «ساعة ونص» = 90. title: short, in the sentence's language, without the date/time words. " +
        "If the day (or the title) is truly missing, set missing to ONE short Arabic question and the fields you can. Never invent a time the sentence does not say.",
      prompt: `Now: ${now.toFormat("yyyy-MM-dd HH:mm")} (${ctx.timezone})\nCalendar:\n${calendar}\n\nSentence: ${sentence}`,
    });
    read = parseJson<Read>(r.text);
  } catch (e) {
    logError({ source: "AI", level: "WARN", message: `quick add could not read the sentence: ${(e as Error)?.message ?? e}`, detail: { step: "quick-add" } });
    return { status: "error", message: "ما قدرت أفهم الجملة هلق. جرّب كمان مرة أو استخدم الفورم." };
  }
  if (!read || typeof read !== "object") return { status: "error", message: "ما فهمت الجملة. جرّب: «محاضرة الأحد الساعة 10»." };

  const title = String(read.title ?? "").trim().slice(0, 200);
  if (read.missing || !title || !read.date || !DATE.test(read.date)) return { status: "needs_info", message: String(read.missing ?? "").trim() || "أي يوم؟ اكتب اليوم أو التاريخ." };
  const time = read.time && TIME.test(read.time) ? read.time : null;
  const endTime = time && read.end_time && TIME.test(read.end_time) ? read.end_time : null;
  const duration = time && !endTime && Number.isFinite(read.duration_minutes) ? Math.max(5, Math.min(7 * 24 * 60, Math.round(read.duration_minutes!))) : null;
  const repeat = read.repeat ? normalizeRepeat({ ...read.repeat, byDay: read.repeat.days ?? read.repeat.byDay, count: read.repeat.count ?? undefined, until: read.repeat.until ?? undefined }) : null;
  const reminders = Array.isArray(read.reminders) ? read.reminders.filter((n) => Number.isFinite(n) && n >= 0 && n <= 43200).slice(0, 6).map(Math.round) : null;

  const input = {
    title,
    start: { date: read.date, time },
    end: endTime ? { date: read.date, time: endTime } : null,
    durationMinutes: duration,
    location: read.location ? String(read.location).slice(0, 200) : null,
    ...(repeat ? { repeat } : {}),
    ...(reminders ? { reminderOffsets: reminders } : {}),
  };
  try {
    const event = await createEvent({ ...ctx, actor: "USER" }, input);
    const minutes = event.endAt ? Math.round((new Date(event.endAt).getTime() - new Date(event.startAt).getTime()) / 60_000) : 60;
    const slot = await checkSlot(ctx, { date: event.start.date, time: event.start.time, durationMinutes: minutes, ignoreId: event.id });
    return { status: "created", event, ...slot };
  } catch (e) {
    const fields = (e as { fieldErrors?: Record<string, string> }).fieldErrors;
    if (fields) return { status: "needs_info", message: Object.values(fields)[0] ?? "راجع التاريخ والوقت." };
    throw e;
  }
}
