import "server-only";
import { db } from "@/server/db/client";
import { buildIcs, type IcsEvent } from "@/server/services/ics";
import { getPreferences } from "@/server/services/preference.service";

/**
 * The person's whole calendar as an .ics text: what the download button gives and what Google / Apple / Outlook read when they SUBSCRIBE
 * to the private feed address (so the phone's own calendar always shows the same events, reminders included).
 */
export async function calendarIcs(userId: string, now = new Date()): Promise<string> {
  const prefs = await getPreferences(userId);
  const defaults = Array.isArray(prefs.eventReminderOffsets) ? (prefs.eventReminderOffsets as unknown[]).filter((n): n is number => typeof n === "number") : [1440, 120];
  const from = new Date(now.getTime() - 90 * 86_400_000);
  const rows = await db.event.findMany({
    where: {
      userId,
      deletedAt: null,
      OR: [{ startAt: { gte: from, lte: new Date(now.getTime() + 2 * 366 * 86_400_000) } }, { rrule: { not: null }, OR: [{ recurrenceEnd: null }, { recurrenceEnd: { gt: from } }] }],
    },
    orderBy: { startAt: "asc" },
    take: 3000,
  });
  const masters = new Set(rows.filter((r) => r.rrule && !r.parentEventId).map((r) => r.id));
  const kids = new Map<string, typeof rows>();
  for (const r of rows) if (r.parentEventId) kids.set(r.parentEventId, [...(kids.get(r.parentEventId) ?? []), r]);
  const alarms = (e: (typeof rows)[number]) => (Array.isArray(e.reminderOffsets) ? (e.reminderOffsets as unknown[]).filter((n): n is number => typeof n === "number") : defaults);
  const out: IcsEvent[] = [];
  for (const e of rows) {
    if (e.parentEventId) {
      // a single changed occurrence of a series that is in the file: its own VEVENT; one of a series that is not: a plain event
      if (masters.has(e.parentEventId) && e.originalOccurrence && e.status !== "CANCELLED") out.push({ id: e.parentEventId, title: e.title, startAt: e.startAt, endAt: e.endAt, allDay: e.allDay, location: e.location, description: e.description, timezone: e.timezone, alarms: alarms(e), recurrenceId: e.originalOccurrence });
      else if (!masters.has(e.parentEventId) && e.status !== "CANCELLED") out.push({ id: e.id, title: e.title, startAt: e.startAt, endAt: e.endAt, allDay: e.allDay, location: e.location, description: e.description, timezone: e.timezone, alarms: alarms(e) });
      continue;
    }
    const mine = kids.get(e.id) ?? [];
    out.push({
      id: e.id,
      title: e.title,
      startAt: e.startAt,
      endAt: e.endAt,
      allDay: e.allDay,
      location: e.location,
      description: e.description,
      rrule: e.rrule,
      status: e.status,
      timezone: e.timezone,
      alarms: alarms(e),
      exdates: mine.filter((k) => k.status === "CANCELLED" && k.originalOccurrence).map((k) => k.originalOccurrence!),
    });
  }
  return buildIcs(out, { name: "Oplex", now });
}
