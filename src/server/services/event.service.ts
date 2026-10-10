import "server-only";
import type { z } from "zod";
import { DateTime } from "luxon";
import { db } from "@/server/db/client";
import type { Event, Prisma } from "@/generated/prisma/client";
import type { EventStatus, Priority } from "@/generated/prisma/enums";
import { localDayRange, localToUtc, utcToLocalParts } from "@/lib/time";
import { EventCreateSchema, EventUpdateSchema, type EventCreateInput, type EventUpdateInput } from "@/lib/validation/event";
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
};

function toDTO(e: Event, ctx: ServiceContext): EventDTO {
  const s = utcToLocalParts(e.startAt, ctx.timezone);
  const en = e.endAt ? utcToLocalParts(e.allDay ? new Date(e.endAt.getTime() - 1) : e.endAt, ctx.timezone) : null;
  return {
    id: e.id,
    title: e.title,
    description: e.description,
    location: e.location,
    category: e.category,
    priority: e.priority,
    status: e.status,
    allDay: e.allDay,
    startAt: e.startAt.toISOString(),
    endAt: e.endAt?.toISOString() ?? null,
    start: { date: s.date, time: e.allDay ? null : s.time },
    end: en ? { date: en.date, time: e.allDay ? null : en.time } : null,
    timezone: e.timezone,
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

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** Events overlapping [from, to). Cancelled ones excluded unless asked. */
export async function listEvents(
  ctx: ServiceContext,
  range: { from: Date; to: Date },
  opts: { includeCancelled?: boolean } = {},
): Promise<EventDTO[]> {
  const events = await db.event.findMany({
    where: {
      userId: ctx.userId,
      deletedAt: null,
      startAt: { lt: range.to },
      OR: [{ endAt: { gt: range.from } }, { endAt: null, startAt: { gte: range.from } }],
      ...(opts.includeCancelled ? {} : { status: { not: "CANCELLED" } }),
    },
    orderBy: { startAt: "asc" },
    take: 500,
  });
  return events.map((e) => toDTO(e, ctx));
}

/** Upcoming events from now, for the dashboard / AI context. */
export async function upcomingEvents(ctx: ServiceContext, days = 7, limit = 20) {
  const now = clock(ctx);
  const { start } = localDayRange(ctx.timezone, now);
  const to = new Date(start.getTime() + (days + 1) * 86_400_000);
  return (await listEvents(ctx, { from: now, to })).slice(0, limit);
}

export async function getEvent(ctx: ServiceContext, id: string) {
  return toDTO(await findOwned(ctx, id), ctx);
}

/** Text search in title / location / description (upcoming first, then past). */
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
  const now = clock(ctx).getTime();
  return events
    .sort((a, b) => {
      const af = a.startAt.getTime() >= now, bf = b.startAt.getTime() >= now;
      if (af !== bf) return af ? -1 : 1; // future first
      return af ? a.startAt.getTime() - b.startAt.getTime() : b.startAt.getTime() - a.startAt.getTime();
    })
    .slice(0, limit)
    .map((e) => toDTO(e, ctx));
}

/** Same-ish title within ±3h → probably the same thing said twice. */
export async function findPossibleDuplicate(ctx: ServiceContext, title: string, startAt: Date) {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const t = norm(title);
  const near = await db.event.findMany({
    where: {
      userId: ctx.userId,
      deletedAt: null,
      status: { not: "CANCELLED" },
      startAt: { gte: new Date(startAt.getTime() - 3 * 3600_000), lte: new Date(startAt.getTime() + 3 * 3600_000) },
    },
  });
  const hit = near.find((e) => {
    const o = norm(e.title);
    return o === t || o.includes(t) || t.includes(o);
  });
  return hit ? toDTO(hit, ctx) : null;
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
      },
    });
    await logActivity(tx, {
      userId: ctx.userId,
      actor: ctx.actor,
      action: "event.created",
      entityType: "EVENT",
      entityId: created.id,
      summary: `أضفت موعد: ${created.title}`,
    });
    await syncEventFollowUps(tx, created, clock(ctx)); // plan "still on?" + reminders
    return created;
  });
  return toDTO(event, ctx);
}

export async function updateEvent(ctx: ServiceContext, id: string, input: EventUpdateInput | unknown): Promise<EventDTO> {
  const d = parse(EventUpdateSchema, input);

  const event = await db.$transaction(async (tx) => {
    const cur = await findOwned(ctx, id, tx);
    const curDto = toDTO(cur, ctx);
    const patch: Prisma.EventUpdateInput = {};

    if (d.title !== undefined) patch.title = d.title;
    if (d.description !== undefined) patch.description = d.description;
    if (d.location !== undefined) patch.location = d.location;
    if (d.category !== undefined) patch.category = d.category;
    if (d.priority !== undefined) patch.priority = d.priority;
    if (d.status !== undefined) patch.status = d.status;

    if (d.start !== undefined || d.end !== undefined || d.durationMinutes !== undefined) {
      // Changing only the start keeps the original duration ("move the meeting to 4").
      const start = d.start ?? curDto.start;
      const keepDuration = d.end === undefined && d.durationMinutes === undefined && cur.endAt && !cur.allDay;
      const duration = keepDuration ? Math.round((cur.endAt!.getTime() - cur.startAt.getTime()) / 60_000) : d.durationMinutes;
      const end = d.end !== undefined ? d.end : keepDuration ? null : start.time === null ? null : curDto.end;
      Object.assign(patch, resolveTimes(start, end, duration, ctx.timezone));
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
    await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action, entityType: "EVENT", entityId: id, summary, changes });
    if (changes.status?.to === "CONFIRMED") await resolveEventConfirmation(tx, ctx.userId, id, clock(ctx));
    await syncEventFollowUps(tx, updated, clock(ctx)); // re-plan; old-version follow-ups get cancelled
    return updated;
  });
  return toDTO(event, ctx);
}

export async function deleteEvent(ctx: ServiceContext, id: string): Promise<EventDTO> {
  const deleted = await db.$transaction(async (tx) => {
    const cur = await findOwned(ctx, id, tx);
    const e = await tx.event.update({ where: { id: cur.id }, data: { deletedAt: clock(ctx) } });
    await logActivity(tx, {
      userId: ctx.userId,
      actor: ctx.actor,
      action: "event.deleted",
      entityType: "EVENT",
      entityId: id,
      summary: `حذفت موعد: ${cur.title}`,
    });
    await syncEventFollowUps(tx, e, clock(ctx)); // deleted → cancels everything pending
    return e;
  });
  return toDTO(deleted, ctx);
}
