import "server-only";
import type { z } from "zod";
import { DateTime } from "luxon";
import { db } from "@/server/db/client";
import { Prisma as PrismaRuntime, type Event, type Prisma } from "@/generated/prisma/client";
import type { EventStatus, Priority } from "@/generated/prisma/enums";
import { localDayRange, localToUtc, utcToLocalParts } from "@/lib/time";
import { EventCreateSchema, EventUpdateSchema, type EventCreateInput, type EventUpdateInput } from "@/lib/validation/event";
import { countBefore, describeRepeat, formatRRule, lastDay, nextOccurrence, normalizeRepeat, occurrences, parseRRule, type Repeat } from "@/lib/recurrence";
import { logActivity } from "@/server/activity/log";
import { NotFoundError, ValidationError } from "@/server/errors";
import { clock, type ServiceContext } from "./context";
import { resolveEventConfirmation, syncEventFollowUps } from "@/server/followups/planner";

export type EventDTO = {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  category: string | null;
  priority: Priority;
  status: EventStatus;
  allDay: boolean;
  startAt: string;
  endAt: string | null;
  start: { date: string; time: string | null }; // local, user's tz
  end: { date: string; time: string | null } | null;
  timezone: string;
  /** The series this belongs to (the id of the repeating event itself), or null. For one occurrence of a series `id` IS the series id: add the day to say which one. */
  seriesId: string | null;
  /** True for one occurrence of a repeating event (it has no row of its own). */
  isOccurrence: boolean;
  /** True for a single occurrence that was changed or cancelled on its own. */
  exception: boolean;
  repeat: Repeat | null;
  repeatText: string | null;
  /** Minutes before the start to remind (null = the person's default). */
  reminderOffsets: number[] | null;
};

/** Which part of a repeating event a change is about. `date` is the local day of the occurrence the person pointed at. */
export type Scope = { mode: "this" | "following" | "all"; date?: string };

const offsetsOf = (e: Event): number[] | null => (Array.isArray(e.reminderOffsets) ? (e.reminderOffsets as unknown[]).filter((n): n is number => typeof n === "number") : null);

function baseOf(e: Event): { date: string; time: string | null } {
  const p = utcToLocalParts(e.startAt, e.timezone);
  return { date: p.date, time: e.allDay ? null : p.time };
}
const durationMs = (e: Event) => (e.endAt ?? e.startAt).getTime() - e.startAt.getTime();
const isMaster = (e: Event) => Boolean(e.rrule) && !e.parentEventId;

function toDTO(e: Event, ctx: ServiceContext, over?: { startAt: Date; endAt: Date | null }): EventDTO {
  const startAt = over?.startAt ?? e.startAt;
  const endAt = over ? over.endAt : e.endAt;
  const s = utcToLocalParts(startAt, ctx.timezone);
  const en = endAt ? utcToLocalParts(e.allDay ? new Date(endAt.getTime() - 1) : endAt, ctx.timezone) : null;
  const repeat = isMaster(e) ? parseRRule(e.rrule) : null;
  return {
    id: e.id,
    title: e.title,
    description: e.description,
    location: e.location,
    category: e.category,
    priority: e.priority,
    status: e.status,
    allDay: e.allDay,
    startAt: startAt.toISOString(),
    endAt: endAt?.toISOString() ?? null,
    start: { date: s.date, time: e.allDay ? null : s.time },
    end: en ? { date: en.date, time: e.allDay ? null : en.time } : null,
    timezone: e.timezone,
    seriesId: repeat ? e.id : (e.parentEventId ?? null),
    isOccurrence: Boolean(over),
    exception: Boolean(e.parentEventId),
    repeat,
    repeatText: repeat ? describeRepeat(repeat, ctx.locale ?? "ar", baseOf(e), e.timezone) : null,
    reminderOffsets: offsetsOf(e),
  };
}

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const fieldErrors: Record<string, string> = {};
  for (const i of r.error.issues) fieldErrors[String(i.path[0] ?? "form")] ??= i.message;
  throw new ValidationError("Invalid event input", fieldErrors);
}

function toUtc(m: { date: string; time: string | null }, tz: string, field: string): Date {
  const r = localToUtc(m.date, m.time, tz);
  if (!r.ok) throw new ValidationError("Invalid date", { [field]: "التاريخ أو الوقت غير صحيح" });
  return r.utc;
}

/** Local start/end/duration → UTC [startAt, endAt). All-day ends at next local midnight. */
function resolveTimes(
  start: { date: string; time: string | null },
  end: { date: string; time: string | null } | null | undefined,
  durationMinutes: number | null | undefined,
  tz: string,
) {
  const allDay = start.time === null;
  const startAt = toUtc({ date: start.date, time: allDay ? null : start.time }, tz, "start");
  let endAt: Date;
  if (allDay) {
    const lastDay = end?.date ?? start.date;
    endAt = DateTime.fromISO(lastDay, { zone: tz }).plus({ days: 1 }).startOf("day").toUTC().toJSDate();
  } else if (end) {
    endAt = toUtc({ date: end.date, time: end.time ?? start.time }, tz, "end");
  } else {
    endAt = new Date(startAt.getTime() + (durationMinutes ?? 60) * 60_000);
  }
  if (endAt <= startAt) throw new ValidationError("End before start", { end: "النهاية لازم تكون بعد البداية" });
  return { startAt, endAt, allDay };
}

async function findOwned(ctx: ServiceContext, id: string, tx: Prisma.TransactionClient = db) {
  const e = await tx.event.findFirst({ where: { id, userId: ctx.userId, deletedAt: null } });
  if (!e) throw new NotFoundError("Event");
  return e;
}

/** The rule as stored: the text, and the end of the last day (so a query can skip finished series). */
function ruleColumns(r: Repeat | null, startBase: { date: string; time: string | null }, tz: string): { rrule: string | null; recurrenceEnd: Date | null } {
  if (!r) return { rrule: null, recurrenceEnd: null };
  const last = lastDay(startBase, tz, r);
  return { rrule: formatRRule(r), recurrenceEnd: last ? DateTime.fromISO(last, { zone: tz }).endOf("day").toUTC().toJSDate() : null };
}

/** The start (UTC) of the occurrence of a repeating event that falls on this local day. */
function occurrenceInstant(master: Event, date: string): Date {
  const rep = parseRRule(master.rrule);
  const day = DateTime.fromISO(date, { zone: master.timezone }).startOf("day");
  if (!rep || !day.isValid) throw new NotFoundError("Occurrence");
  const hit = occurrences(baseOf(master), master.timezone, rep, { from: day.toJSDate(), to: day.plus({ days: 1 }).toJSDate() }, 1)[0];
  if (!hit) throw new NotFoundError("Occurrence");
  return hit;
}

/**
 * A single changed occurrence is matched to its slot by the LOCAL DAY it replaces, not by the exact minute: when the whole series
 * moves from 17:00 to 16:00 the changes made to single days must still belong to those days.
 */
const dayKey = (at: Date, tz: string) => DateTime.fromJSDate(at, { zone: tz }).toISODate()!;
async function childOnDay(tx: Prisma.TransactionClient, master: Event, at: Date): Promise<Event | null> {
  const day = DateTime.fromJSDate(at, { zone: master.timezone }).startOf("day");
  return tx.event.findFirst({ where: { parentEventId: master.id, deletedAt: null, originalOccurrence: { gte: day.toJSDate(), lt: day.plus({ days: 1 }).toJSDate() } } });
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/**
 * Events overlapping [from, to), repeating ones expanded into their occurrences (an occurrence that was changed or cancelled on its own
 * shows its own version instead). Cancelled ones excluded unless asked.
 */
export async function listEvents(
  ctx: ServiceContext,
  range: { from: Date; to: Date },
  opts: { includeCancelled?: boolean } = {},
): Promise<EventDTO[]> {
  const status = opts.includeCancelled ? {} : { status: { not: "CANCELLED" as const } };
  const [rows, masters] = await Promise.all([
    db.event.findMany({
      where: {
        userId: ctx.userId,
        deletedAt: null,
        rrule: null,
        startAt: { lt: range.to },
        OR: [{ endAt: { gt: range.from } }, { endAt: null, startAt: { gte: range.from } }],
        ...status,
      },
      orderBy: { startAt: "asc" },
      take: 500,
    }),
    db.event.findMany({
      where: { userId: ctx.userId, deletedAt: null, rrule: { not: null }, parentEventId: null, startAt: { lt: range.to }, OR: [{ recurrenceEnd: null }, { recurrenceEnd: { gt: range.from } }], ...status },
      take: 200,
    }),
  ]);
  const out = rows.map((e) => toDTO(e, ctx));
  if (masters.length) {
    const tzOf = new Map(masters.map((m) => [m.id, m.timezone]));
    const replaced = new Set(
      (
        await db.event.findMany({
          where: { parentEventId: { in: masters.map((m) => m.id) }, deletedAt: null, originalOccurrence: { gte: new Date(range.from.getTime() - 8 * 86_400_000), lt: new Date(range.to.getTime() + 86_400_000) } },
          select: { parentEventId: true, originalOccurrence: true },
        })
      ).map((k) => `${k.parentEventId}:${dayKey(k.originalOccurrence!, tzOf.get(k.parentEventId!)!)}`),
    );
    for (const m of masters) {
      const rep = parseRRule(m.rrule);
      if (!rep) continue;
      const dur = durationMs(m);
      for (const at of occurrences(baseOf(m), m.timezone, rep, { from: new Date(range.from.getTime() - dur), to: range.to }, 400)) {
        if (replaced.has(`${m.id}:${dayKey(at, m.timezone)}`)) continue;
        const end = new Date(at.getTime() + dur);
        if (end <= range.from && dur > 0) continue;
        out.push(toDTO(m, ctx, { startAt: at, endAt: m.endAt ? end : null }));
      }
    }
    out.sort((a, b) => a.startAt.localeCompare(b.startAt));
  }
  return out.slice(0, 500);
}

/** Upcoming events from now, for the dashboard / AI context. */
export async function upcomingEvents(ctx: ServiceContext, days = 7, limit = 20) {
  const now = clock(ctx);
  const { start } = localDayRange(ctx.timezone, now);
  const to = new Date(start.getTime() + (days + 1) * 86_400_000);
  return (await listEvents(ctx, { from: now, to })).slice(0, limit);
}

/** One event by id. For a repeating event: the series itself (its first occurrence + the rule). */
export async function getEvent(ctx: ServiceContext, id: string) {
  return toDTO(await findOwned(ctx, id), ctx);
}

/** One occurrence of a repeating event, by local day. */
export async function getOccurrence(ctx: ServiceContext, id: string, date: string): Promise<EventDTO> {
  const e = await findOwned(ctx, id);
  if (!isMaster(e)) return toDTO(e, ctx);
  const at = occurrenceInstant(e, date);
  const child = await childOnDay(db, e, at);
  if (child) return toDTO(child, ctx);
  return toDTO(e, ctx, { startAt: at, endAt: e.endAt ? new Date(at.getTime() + durationMs(e)) : null });
}

/** Text search in title / location / description (upcoming first, then past). A repeating event shows its next occurrence. */
export async function searchEvents(ctx: ServiceContext, query: string, limit = 10): Promise<EventDTO[]> {
  const q = query.trim();
  if (!q) return [];
  const events = await db.event.findMany({
    where: {
      userId: ctx.userId,
      deletedAt: null,
      OR: [{ title: { contains: q, mode: "insensitive" } }, { location: { contains: q, mode: "insensitive" } }, { description: { contains: q, mode: "insensitive" } }],
    },
    orderBy: { startAt: "desc" },
    take: 50,
  });
  const now = clock(ctx);
  const shown = events.map((e) => {
    const rep = isMaster(e) ? parseRRule(e.rrule) : null;
    const next = rep ? nextOccurrence(baseOf(e), e.timezone, rep, now) : null;
    return { e, at: next ?? e.startAt, next };
  });
  return shown
    .sort((a, b) => {
      const af = a.at.getTime() >= now.getTime(), bf = b.at.getTime() >= now.getTime();
      if (af !== bf) return af ? -1 : 1; // future first
      return af ? a.at.getTime() - b.at.getTime() : b.at.getTime() - a.at.getTime();
    })
    .slice(0, limit)
    .map(({ e, next }) => (next ? toDTO(e, ctx, { startAt: next, endAt: e.endAt ? new Date(next.getTime() + durationMs(e)) : null }) : toDTO(e, ctx)));
}

/** Same-ish title within ±3h → probably the same thing said twice. */
export async function findPossibleDuplicate(ctx: ServiceContext, title: string, startAt: Date) {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const t = norm(title);
  const near = await listEvents(ctx, { from: new Date(startAt.getTime() - 3 * 3600_000), to: new Date(startAt.getTime() + 3 * 3600_000) });
  return (
    near.find((e) => {
      if (Math.abs(new Date(e.startAt).getTime() - startAt.getTime()) > 3 * 3600_000) return false;
      const o = norm(e.title);
      return o === t || o.includes(t) || t.includes(o);
    }) ?? null
  );
}

/** Timed events that overlap [startAt, endAt) (all-day ones don't count as a clash). `ignoreId` leaves out the event being moved (and its whole series). */
export async function findConflicts(ctx: ServiceContext, startAt: Date, endAt: Date, opts: { ignoreId?: string } = {}): Promise<EventDTO[]> {
  const near = await listEvents(ctx, { from: startAt, to: endAt });
  return near.filter((e) => !e.allDay && e.id !== opts.ignoreId && e.seriesId !== opts.ignoreId && new Date(e.startAt) < endAt && new Date(e.endAt ?? e.startAt) > startAt);
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

export function previewEventTimes(ctx: ServiceContext, input: unknown) {
  const d = parse(EventCreateSchema, input);
  return resolveTimes(d.start, d.end, d.durationMinutes, ctx.timezone);
}

export async function createEvent(ctx: ServiceContext, input: EventCreateInput | unknown): Promise<EventDTO> {
  const d = parse(EventCreateSchema, input);
  const times = resolveTimes(d.start, d.end, d.durationMinutes, ctx.timezone);
  const repeat = normalizeRepeat(d.repeat);
  if (d.repeat && !repeat) throw new ValidationError("Invalid repeat", { repeat: "التكرار مش صحيح" });

  const event = await db.$transaction(async (tx) => {
    const created = await tx.event.create({
      data: {
        userId: ctx.userId,
        title: d.title,
        description: d.description ?? null,
        location: d.location ?? null,
        category: d.category ?? null,
        priority: d.priority,
        ...times,
        timezone: ctx.timezone,
        source: ctx.actor === "AI" ? "AI_CHAT" : "MANUAL",
        ...ruleColumns(repeat, { date: d.start.date, time: d.start.time }, ctx.timezone),
        ...(d.reminderOffsets ? { reminderOffsets: d.reminderOffsets } : {}),
      },
    });
    await logActivity(tx, {
      userId: ctx.userId,
      actor: ctx.actor,
      action: "event.created",
      entityType: "EVENT",
      entityId: created.id,
      summary: `أضفت موعد: ${created.title}${repeat ? " (متكرر)" : ""}`,
    });
    await syncEventFollowUps(tx, created, clock(ctx)); // plan "still on?" + reminders
    return created;
  });
  return toDTO(event, ctx);
}

/** The ordinary edit of ONE row (a plain event, a whole series, or a single changed occurrence). */
async function applyUpdate(tx: Prisma.TransactionClient, ctx: ServiceContext, cur: Event, d: z.output<typeof EventUpdateSchema>, o: { keepStartDate?: boolean } = {}): Promise<Event> {
  const curDto = toDTO(cur, ctx);
  const patch: Prisma.EventUpdateInput = {};

  if (d.title !== undefined) patch.title = d.title;
  if (d.description !== undefined) patch.description = d.description;
  if (d.location !== undefined) patch.location = d.location;
  if (d.category !== undefined) patch.category = d.category;
  if (d.priority !== undefined) patch.priority = d.priority;
  if (d.status !== undefined) patch.status = d.status;
  if (d.reminderOffsets !== undefined) patch.reminderOffsets = d.reminderOffsets === null ? PrismaRuntime.DbNull : d.reminderOffsets;

  if (d.start !== undefined || d.end !== undefined || d.durationMinutes !== undefined) {
    // Changing only the start keeps the original duration ("move the meeting to 4").
    const start = d.start ? (o.keepStartDate ? { date: curDto.start.date, time: d.start.time } : d.start) : curDto.start;
    const keepDuration = d.end === undefined && d.durationMinutes === undefined && cur.endAt && !cur.allDay;
    const duration = keepDuration ? Math.round((cur.endAt!.getTime() - cur.startAt.getTime()) / 60_000) : d.durationMinutes;
    const end = d.end !== undefined ? d.end : keepDuration ? null : start.time === null ? null : curDto.end;
    Object.assign(patch, resolveTimes(start, end, duration, ctx.timezone));
  }

  if (d.repeat !== undefined && !cur.parentEventId) {
    const repeat = normalizeRepeat(d.repeat);
    if (d.repeat && !repeat) throw new ValidationError("Invalid repeat", { repeat: "التكرار مش صحيح" });
    const nextStart = (patch.startAt as Date | undefined) ?? cur.startAt;
    const startBase = { date: utcToLocalParts(nextStart, cur.timezone).date, time: cur.allDay && patch.allDay !== false ? null : utcToLocalParts(nextStart, cur.timezone).time };
    Object.assign(patch, ruleColumns(repeat, startBase, cur.timezone));
  } else if (isMaster(cur) && (patch.startAt || patch.allDay !== undefined)) {
    // a series whose start moved: its end-of-series day moves with the rule
    const rep = parseRRule(cur.rrule);
    const nextStart = (patch.startAt as Date | undefined) ?? cur.startAt;
    if (rep) Object.assign(patch, ruleColumns(rep, { date: utcToLocalParts(nextStart, cur.timezone).date, time: cur.allDay ? null : utcToLocalParts(nextStart, cur.timezone).time }, cur.timezone));
  }

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  const norm = (v: unknown) => (v instanceof Date ? v.toISOString() : JSON.stringify(v));
  for (const [k, to] of Object.entries(patch)) {
    const from = cur[k as keyof Event];
    if (norm(from) !== norm(to)) changes[k] = { from, to };
  }
  if (Object.keys(changes).length === 0) return cur;

  const timeChanged = Boolean(changes.startAt || changes.endAt || changes.allDay);
  if (timeChanged) patch.scheduleVersion = { increment: 1 }; // invalidates planned follow-ups
  const updated = await tx.event.update({ where: { id: cur.id }, data: patch });

  const action = changes.status?.to === "CANCELLED" ? "event.cancelled" : timeChanged ? "event.rescheduled" : "event.updated";
  const fmt = (dt: Date) => DateTime.fromJSDate(dt, { zone: ctx.timezone }).setLocale("ar").toFormat("ccc d/L h:mm a");
  const summary =
    action === "event.rescheduled"
      ? `غيّرت موعد ${updated.title} من ${fmt(cur.startAt)} → ${fmt(updated.startAt)}`
      : action === "event.cancelled"
        ? `ألغيت: ${updated.title}`
        : `عدّلت موعد: ${updated.title}`;
  await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action, entityType: "EVENT", entityId: cur.id, summary, changes });
  if (changes.status?.to === "CONFIRMED") await resolveEventConfirmation(tx, ctx.userId, cur.id, clock(ctx));
  await syncEventFollowUps(tx, updated, clock(ctx)); // re-plan; old-version follow-ups get cancelled
  return updated;
}
export async function updateEvent(ctx: ServiceContext, id: string, input: EventUpdateInput | unknown, scope?: Scope): Promise<EventDTO> {
  const d = parse(EventUpdateSchema, input);

  const result = await db.$transaction(async (tx) => {
    const cur = await findOwned(ctx, id, tx);
    // a plain event, a single changed occurrence, or no scope given: an ordinary edit
    if (!isMaster(cur) || !scope || (scope.mode === "all" && !scope.date)) return { row: await applyUpdate(tx, ctx, cur, d) };

    const at = scope.date ? occurrenceInstant(cur, scope.date) : cur.startAt;
    const sameDay = (x?: { date: string }) => !x || !scope.date || x.date === scope.date;

    if (scope.mode === "all") {
      if (!sameDay(d.start ?? undefined)) throw new ValidationError("Series day", { start: "لتغيير اليوم لموعد واحد اختار «هالمرة بس»." });
      return { row: await applyUpdate(tx, ctx, cur, d, { keepStartDate: true }) };
    }

    if (scope.mode === "this") {
      const existing = await childOnDay(tx, cur, at);
      const child =
        existing ??
        (await tx.event.create({
          data: {
            userId: ctx.userId,
            title: cur.title,
            description: cur.description,
            location: cur.location,
            category: cur.category,
            priority: cur.priority,
            status: cur.status,
            source: cur.source,
            followUpsEnabled: cur.followUpsEnabled,
            ...(offsetsOf(cur) ? { reminderOffsets: offsetsOf(cur)! } : {}),
            timezone: cur.timezone,
            allDay: cur.allDay,
            startAt: at,
            endAt: cur.endAt ? new Date(at.getTime() + durationMs(cur)) : null,
            parentEventId: cur.id,
            originalOccurrence: at,
          },
        }));
      const row = await applyUpdate(tx, ctx, child, { ...d, repeat: undefined });
      await syncEventFollowUps(tx, cur, clock(ctx)); // the series skips this occurrence now
      return { row };
    }

    // following: this occurrence and every later one
    if (at.getTime() === cur.startAt.getTime()) return { row: await applyUpdate(tx, ctx, cur, d, { keepStartDate: !d.start || d.start.date === scope.date }) };
    const rep = parseRRule(cur.rrule)!;
    const used = countBefore(baseOf(cur), cur.timezone, rep, at);
    const dayBefore = DateTime.fromJSDate(at, { zone: cur.timezone }).minus({ days: 1 }).toISODate()!;
    const oldRule: Repeat = rep.count ? { ...rep, count: Math.max(1, used) } : { ...rep, until: dayBefore };
    await tx.event.update({ where: { id: cur.id }, data: ruleColumns(oldRule, baseOf(cur), cur.timezone) });
    const newRule: Repeat | null = d.repeat !== undefined ? normalizeRepeat(d.repeat) : rep.count ? { ...rep, count: Math.max(1, rep.count - used) } : rep;
    const head = await tx.event.create({
      data: {
        userId: ctx.userId,
        title: cur.title,
        description: cur.description,
        location: cur.location,
        category: cur.category,
        priority: cur.priority,
        status: cur.status,
        source: cur.source,
        followUpsEnabled: cur.followUpsEnabled,
        ...(offsetsOf(cur) ? { reminderOffsets: offsetsOf(cur)! } : {}),
        timezone: cur.timezone,
        allDay: cur.allDay,
        startAt: at,
        endAt: cur.endAt ? new Date(at.getTime() + durationMs(cur)) : null,
        ...ruleColumns(newRule, { date: utcToLocalParts(at, cur.timezone).date, time: cur.allDay ? null : utcToLocalParts(at, cur.timezone).time }, cur.timezone),
      },
    });
    await tx.event.updateMany({ where: { parentEventId: cur.id, originalOccurrence: { gte: at } }, data: { parentEventId: head.id } }); // later single changes follow the new series
    const row = await applyUpdate(tx, ctx, head, { ...d, repeat: undefined }, { keepStartDate: !d.start || d.start.date === scope.date });
    await syncEventFollowUps(tx, await findOwned(ctx, cur.id, tx), clock(ctx));
    return { row };
  });
  return toDTO(result.row, ctx);
}

export async function deleteEvent(ctx: ServiceContext, id: string, scope?: Scope): Promise<EventDTO> {
  const deleted = await db.$transaction(async (tx) => {
    const cur = await findOwned(ctx, id, tx);

    if (isMaster(cur) && scope && !(scope.mode === "all" && !scope.date)) {
      const at = scope.date ? occurrenceInstant(cur, scope.date) : cur.startAt;
      if (scope.mode === "this") {
        // one occurrence: it is cancelled on its own (the series stays)
        const existing = await childOnDay(tx, cur, at);
        const child =
          existing ??
          (await tx.event.create({
            data: { userId: ctx.userId, title: cur.title, priority: cur.priority, source: cur.source, timezone: cur.timezone, allDay: cur.allDay, startAt: at, endAt: cur.endAt ? new Date(at.getTime() + durationMs(cur)) : null, parentEventId: cur.id, originalOccurrence: at, followUpsEnabled: false },
          }));
        const row = await applyUpdate(tx, ctx, child, { status: "CANCELLED" } as z.output<typeof EventUpdateSchema>);
        await syncEventFollowUps(tx, cur, clock(ctx));
        return row;
      }
      if (scope.mode === "following" && at.getTime() > cur.startAt.getTime()) {
        const rep = parseRRule(cur.rrule)!;
        const used = countBefore(baseOf(cur), cur.timezone, rep, at);
        const dayBefore = DateTime.fromJSDate(at, { zone: cur.timezone }).minus({ days: 1 }).toISODate()!;
        const rule: Repeat = rep.count ? { ...rep, count: Math.max(1, used) } : { ...rep, until: dayBefore };
        const updated = await tx.event.update({ where: { id: cur.id }, data: ruleColumns(rule, baseOf(cur), cur.timezone) });
        await tx.event.updateMany({ where: { parentEventId: cur.id, originalOccurrence: { gte: at } }, data: { deletedAt: clock(ctx) } });
        await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action: "event.updated", entityType: "EVENT", entityId: id, summary: `أنهيت التكرار: ${cur.title}` });
        await syncEventFollowUps(tx, updated, clock(ctx));
        return updated;
      }
      // «following» from the first occurrence = the whole series
    }

    const now = clock(ctx);
    const e = await tx.event.update({ where: { id: cur.id }, data: { deletedAt: now } });
    if (isMaster(cur)) await tx.event.updateMany({ where: { parentEventId: cur.id, deletedAt: null }, data: { deletedAt: now } }); // its single changed occurrences go too
    await logActivity(tx, {
      userId: ctx.userId,
      actor: ctx.actor,
      action: "event.deleted",
      entityType: "EVENT",
      entityId: id,
      summary: `حذفت موعد: ${cur.title}`,
    });
    await syncEventFollowUps(tx, e, now); // deleted → cancels everything pending
    return e;
  });
  return toDTO(deleted, ctx);
}

/** Undo of a delete: the event comes back (a series with its single changes), with its reminders. */
export async function restoreEvent(ctx: ServiceContext, id: string): Promise<EventDTO> {
  const restored = await db.$transaction(async (tx) => {
    const gone = await tx.event.findFirst({ where: { id, userId: ctx.userId, deletedAt: { not: null } } });
    if (!gone) throw new NotFoundError("Event");
    const e = await tx.event.update({ where: { id }, data: { deletedAt: null } });
    if (isMaster(gone)) await tx.event.updateMany({ where: { parentEventId: id, deletedAt: gone.deletedAt }, data: { deletedAt: null } });
    await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action: "event.created", entityType: "EVENT", entityId: id, summary: `رجّعت موعد: ${e.title}` });
    await syncEventFollowUps(tx, e, clock(ctx));
    return e;
  });
  return toDTO(restored, ctx);
}
