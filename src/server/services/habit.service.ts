import "server-only";
import { DateTime } from "luxon";
import { db } from "@/server/db/client";
import { NotFoundError, ValidationError } from "@/server/errors";
import { clock, type ServiceContext } from "./context";

/** Daily habits: one log row per local day it was done. The streak counts back from today (or yesterday: today is still open). */
export type HabitDTO = { id: string; name: string; perWeek: number; doneToday: boolean; streak: number; last7: number; best30: number };

const dayOf = (ctx: ServiceContext, offset = 0) => DateTime.fromJSDate(clock(ctx), { zone: ctx.timezone }).minus({ days: -offset }).toFormat("yyyy-MM-dd");

export function streakOf(days: Set<string>, today: string): number {
  let d = DateTime.fromISO(today);
  if (!days.has(d.toFormat("yyyy-MM-dd"))) d = d.minus({ days: 1 });
  let n = 0;
  while (days.has(d.toFormat("yyyy-MM-dd"))) {
    n++;
    d = d.minus({ days: 1 });
  }
  return n;
}

export async function listHabits(ctx: ServiceContext): Promise<HabitDTO[]> {
  const today = dayOf(ctx);
  const since = DateTime.fromISO(today).minus({ days: 400 }).toFormat("yyyy-MM-dd");
  const rows = await db.habit.findMany({ where: { userId: ctx.userId, archived: false }, orderBy: { createdAt: "asc" }, include: { logs: { where: { day: { gte: since } }, select: { day: true } } } });
  const week = DateTime.fromISO(today).minus({ days: 6 }).toFormat("yyyy-MM-dd");
  const month = DateTime.fromISO(today).minus({ days: 29 }).toFormat("yyyy-MM-dd");
  return rows.map((h) => {
    const days = new Set(h.logs.map((l) => l.day));
    const within = (from: string) => [...days].filter((d) => d >= from && d <= today).length;
    return { id: h.id, name: h.name, perWeek: h.perWeek, doneToday: days.has(today), streak: streakOf(days, today), last7: within(week), best30: within(month) };
  });
}

export async function createHabit(ctx: ServiceContext, input: { name: string; perWeek?: number }) {
  const name = input.name.trim().slice(0, 60);
  if (!name) throw new ValidationError("Empty", { name: "شو اسم العادة؟" });
  const old = await db.habit.findFirst({ where: { userId: ctx.userId, name: { equals: name, mode: "insensitive" } } });
  if (old) {
    if (old.archived) await db.habit.update({ where: { id: old.id }, data: { archived: false } });
    return { id: old.id, name: old.name, existed: true };
  }
  if ((await db.habit.count({ where: { userId: ctx.userId, archived: false } })) >= 20) throw new ValidationError("Too many", { name: "عندك 20 عادة، احذف وحدة أول." });
  const h = await db.habit.create({ data: { userId: ctx.userId, name, perWeek: Math.min(7, Math.max(1, input.perWeek ?? 7)) } });
  return { id: h.id, name: h.name, existed: false };
}

async function findHabit(ctx: ServiceContext, name: string) {
  const all = await db.habit.findMany({ where: { userId: ctx.userId, archived: false } });
  const w = name.trim().toLowerCase();
  return all.find((h) => h.name.toLowerCase() === w) ?? all.find((h) => h.name.toLowerCase().includes(w) || w.includes(h.name.toLowerCase())) ?? null;
}

/** Mark a habit done (or undone) for a day (today by default). */
export async function logHabit(ctx: ServiceContext, name: string, o: { date?: string; done?: boolean } = {}) {
  const h = await findHabit(ctx, name);
  if (!h) throw new NotFoundError("Habit");
  const day = o.date ?? dayOf(ctx);
  if (day > dayOf(ctx)) throw new ValidationError("Future", { date: "ما بقدر أسجّل يوم لسا ما إجا." });
  if (o.done === false) await db.habitLog.deleteMany({ where: { habitId: h.id, day } });
  else await db.habitLog.upsert({ where: { habitId_day: { habitId: h.id, day } }, create: { habitId: h.id, day }, update: {} });
  const status = (await listHabits(ctx)).find((x) => x.id === h.id)!;
  return { ...status, day, done: o.done !== false };
}

export async function deleteHabit(ctx: ServiceContext, name: string) {
  const h = await findHabit(ctx, name);
  if (!h) throw new NotFoundError("Habit");
  await db.habit.delete({ where: { id: h.id } });
  return { name: h.name };
}
