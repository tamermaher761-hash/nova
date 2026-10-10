import "server-only";
import { DateTime } from "luxon";
import type { Priority } from "@/generated/prisma/enums";
import { getPreferences } from "@/server/services/preference.service";
import { listEvents, type EventDTO } from "@/server/services/event.service";
import { listTasks, type TaskDTO } from "@/server/services/task.service";
import { clock, type ServiceContext } from "@/server/services/context";

/**
 * Deterministic planning brain used by the dashboard AND by the AI tools.
 * Pure data → no hallucinated items; the LLM only explains the result.
 */

const BUFFER_MIN = 10;
const DEFAULT_TASK_MIN = 30;
const PRIORITY_SCORE: Record<Priority, number> = { URGENT: 40, HIGH: 25, MEDIUM: 10, LOW: 0 };

type Slot = { start: string; end: string; minutes: number };

function dayWindow(date: string, tz: string, startMin: number, endMin: number) {
  const d = DateTime.fromISO(date, { zone: tz }).startOf("day");
  return { from: d.plus({ minutes: startMin }), to: d.plus({ minutes: endMin }) };
}

/** Free gaps (≥ minMinutes) in a local day, inside working hours, around timed events. */
export async function findFreeSlots(ctx: ServiceContext, date: string, minMinutes = 30): Promise<{ slots: Slot[]; busy: EventDTO[] }> {
  const prefs = await getPreferences(ctx.userId);
  const now = DateTime.fromJSDate(clock(ctx), { zone: ctx.timezone });
  const window = dayWindow(date, ctx.timezone, prefs.workdayStartMinute, prefs.workdayEndMinute);
  const to = window.to;
  let from = window.from;
  if (from < now) from = now.plus({ minutes: 5 - (now.minute % 5) }).startOf("minute");
  if (from >= to) return { slots: [], busy: [] };

  const busy = (await listEvents(ctx, { from: from.toJSDate(), to: to.toJSDate() })).filter((e) => !e.allDay);
  const blocks = busy
    .map((e) => ({
      s: DateTime.fromISO(e.startAt, { zone: ctx.timezone }).minus({ minutes: BUFFER_MIN }),
      e: DateTime.fromISO(e.endAt ?? e.startAt, { zone: ctx.timezone }).plus({ minutes: BUFFER_MIN }),
    }))
    .sort((a, b) => a.s.toMillis() - b.s.toMillis());

  const slots: Slot[] = [];
  let cursor = from;
  const push = (a: DateTime, b: DateTime) => {
    const minutes = Math.floor(b.diff(a, "minutes").minutes);
    if (minutes >= minMinutes) slots.push({ start: a.toFormat("HH:mm"), end: b.toFormat("HH:mm"), minutes });
  };
  for (const b of blocks) {
    if (b.s > cursor) push(cursor, b.s < to ? b.s : to);
    if (b.e > cursor) cursor = b.e;
    if (cursor >= to) break;
  }
  if (cursor < to) push(cursor, to);
  return { slots, busy };
}

export type Suggestion = { task: TaskDTO; score: number; reasons: string[]; minutes: number; fits: boolean };

function scoreTask(t: TaskDTO, now: DateTime, tz: string): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = PRIORITY_SCORE[t.priority];
  if (t.priority === "URGENT" || t.priority === "HIGH") reasons.push(t.priority === "URGENT" ? "عاجلة" : "أولوية عالية");
  if (t.effectiveStatus === "OVERDUE") {
    score += 100;
    reasons.unshift("متأخرة");
  } else if (t.dueAt) {
    const due = DateTime.fromISO(t.dueAt, { zone: tz });
    const hours = due.diff(now, "hours").hours;
    if (due.hasSame(now, "day")) {
      score += 60 + Math.max(0, 12 - hours) * 2;
      reasons.unshift(t.dueHasTime ? `لازم تخلص قبل ${due.setLocale("ar").toFormat("h:mm a")}` : "مستحقة اليوم");
    } else if (hours < 48) {
      score += 30;
      reasons.unshift("مستحقة بكرا");
    } else if (hours < 24 * 7) score += 10;
  }
  if (t.status === "IN_PROGRESS") {
    score += 15;
    reasons.push("بلّشت فيها");
  }
  return { score, reasons };
}

/** "What should I do now?" — free time until the next commitment + best-fitting tasks. */
export async function whatNow(ctx: ServiceContext) {
  const prefs = await getPreferences(ctx.userId);
  const now = DateTime.fromJSDate(clock(ctx), { zone: ctx.timezone });
  const endOfDay = now.startOf("day").plus({ minutes: prefs.workdayEndMinute });
  const horizon = endOfDay > now ? endOfDay : now.endOf("day");

  const today = await listEvents(ctx, { from: now.minus({ hours: 12 }).toJSDate(), to: now.endOf("day").toJSDate() });
  const timed = today.filter((e) => !e.allDay);
  const current = timed.find((e) => DateTime.fromISO(e.startAt) <= now && (e.endAt ? DateTime.fromISO(e.endAt) > now : false)) ?? null;
  const next = timed.find((e) => DateTime.fromISO(e.startAt) > now) ?? null;

  const until = next ? DateTime.fromISO(next.startAt, { zone: ctx.timezone }).minus({ minutes: BUFFER_MIN }) : horizon;
  const available = current ? 0 : Math.max(0, Math.floor(until.diff(now, "minutes").minutes));

  const open = await listTasks(ctx, "all");
  const suggestions: Suggestion[] = open
    .map((task) => {
      const { score, reasons } = scoreTask(task, now, ctx.timezone);
      const minutes = task.estimatedMinutes ?? DEFAULT_TASK_MIN;
      const fits = available >= minutes;
      if (next && fits) reasons.push(`بتلحق قبل ${next.title}`);
      return { task, score: score + (fits ? 20 : 0), reasons, minutes, fits };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const minuteOfDay = now.hour * 60 + now.minute;
  return {
    now: now.toISO()!,
    outsideWorkingHours: minuteOfDay < prefs.workdayStartMinute || minuteOfDay >= prefs.workdayEndMinute,
    availableMinutes: available,
    currentEvent: current,
    nextEvent: next,
    suggestions,
  };
}

/** Morning summary built only from real data. */
export async function buildBriefing(ctx: ServiceContext) {
  const now = DateTime.fromJSDate(clock(ctx), { zone: ctx.timezone });
  const events = await listEvents(ctx, { from: now.startOf("day").toJSDate(), to: now.endOf("day").toJSDate() });
  const open = await listTasks(ctx, "today");
  const overdue = open.filter((t) => t.effectiveStatus === "OVERDUE");
  const priorities = open
    .map((t) => ({ t, ...scoreTask(t, now, ctx.timezone) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.t.title);
  const nextEvent = events.find((e) => !e.allDay && DateTime.fromISO(e.startAt) > now) ?? null;
  return { date: now.toISODate()!, events, tasksToday: open.length - overdue.length, overdue: overdue.length, priorities, nextEvent };
}

export function briefingText(b: Awaited<ReturnType<typeof buildBriefing>>, tz: string, name?: string) {
  const t = (iso: string) => DateTime.fromISO(iso, { zone: tz }).setLocale("ar").toFormat("h:mm a");
  const lines = [`صباح الخير${name ? ` ${name}` : ""} 👋`, "", "اليوم:"];
  lines.push(`📅 ${b.events.length} ${b.events.length === 1 ? "موعد" : "مواعيد"}`);
  lines.push(`✅ ${b.tasksToday} ${b.tasksToday === 1 ? "مهمة" : "مهام"}${b.overdue ? ` (+${b.overdue} متأخرة)` : ""}`);
  if (b.nextEvent) lines.push(`⏰ أول موعد: ${b.nextEvent.title} الساعة ${t(b.nextEvent.startAt)}`);
  if (b.priorities.length) {
    lines.push("", "أولوياتك اليوم:");
    b.priorities.forEach((p, i) => lines.push(`${i + 1}. ${p}`));
  }
  if (!b.events.length && !b.tasksToday && !b.overdue) lines.push("", "يومك فاضي — احكيلي إذا بدك نخطط لشي 🙂");
  return lines.join("\n");
}
