import "server-only";
import { DateTime } from "luxon";
import { db } from "@/server/db/client";
import type { ServiceContext } from "@/server/services/context";
import { createEvent, deleteEvent, updateEvent } from "@/server/services/event.service";
import { parseRRule } from "@/lib/recurrence";

/**
 * Reading an .ics file (exported from Google Calendar, Apple Calendar, Outlook…) into the calendar: one-off events, all-day events,
 * repeating events (the rule, the cancelled days, the days changed on their own) and reminders' absence is fine: the person's own
 * reminder settings apply. Anything the rule language of Oplex cannot say is simplified (and counted), never dropped silently.
 */
export type IcsItem = {
  uid: string;
  title: string;
  start: Date;
  end: Date | null;
  allDay: boolean;
  tz: string | null;
  location: string | null;
  description: string | null;
  rrule: string | null;
  exdates: Date[];
  recurrenceId: Date | null;
  cancelled: boolean;
};

const unescapeText = (s: string) => s.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");

type Prop = { name: string; params: Record<string, string>; value: string };

function parseLine(line: string): Prop | null {
  const colon = (() => {
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') quoted = !quoted;
      else if (line[i] === ":" && !quoted) return i;
    }
    return -1;
  })();
  if (colon < 1) return null;
  const [name, ...rest] = line.slice(0, colon).split(";");
  const params: Record<string, string> = {};
  for (const p of rest) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) };
}

/** 20261013 / 20261013T100000 / 20261013T100000Z, with the zone from TZID (or the person's own zone when there is none). */
function parseWhen(p: Prop, fallbackTz: string): { at: Date; allDay: boolean; tz: string | null } | null {
  const v = p.value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
  if (!m) return null;
  const date = p.params.VALUE === "DATE" || !m[4];
  const zone = m[7] ? "UTC" : (p.params.TZID && DateTime.local().setZone(p.params.TZID).isValid ? p.params.TZID : fallbackTz);
  const dt = DateTime.fromObject({ year: +m[1], month: +m[2], day: +m[3], hour: date ? 0 : +m[4], minute: date ? 0 : +m[5] }, { zone });
  return dt.isValid ? { at: dt.toUTC().toJSDate(), allDay: date, tz: m[7] ? null : zone } : null;
}

function parseDuration(v: string): number | null {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(v.trim());
  if (!m) return null;
  return ((+m[1] || 0) * 7 * 24 * 60 + (+m[2] || 0) * 24 * 60 + (+m[3] || 0) * 60 + (+m[4] || 0)) * 60_000;
}

export function parseIcs(text: string, fallbackTz = "UTC"): IcsItem[] {
  const lines = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const out: IcsItem[] = [];
  let cur: { props: Prop[] } | null = null;
  let alarm = 0;
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (line === "BEGIN:VEVENT") cur = { props: [] };
    else if (line === "END:VEVENT" && cur) {
      const get = (n: string) => cur!.props.find((p) => p.name === n);
      const s = get("DTSTART");
      const start = s ? parseWhen(s, fallbackTz) : null;
      if (start) {
        const e = get("DTEND");
        const dur = get("DURATION");
        let end = e ? (parseWhen(e, fallbackTz)?.at ?? null) : dur && parseDuration(dur.value) ? new Date(start.at.getTime() + parseDuration(dur.value)!) : null;
        if (end && end <= start.at) end = null;
        out.push({
          uid: get("UID")?.value ?? `${start.at.getTime()}`,
          title: unescapeText(get("SUMMARY")?.value ?? "").trim().slice(0, 200) || "موعد",
          start: start.at,
          end,
          allDay: start.allDay,
          tz: start.tz,
          location: unescapeText(get("LOCATION")?.value ?? "").trim().slice(0, 200) || null,
          description: unescapeText(get("DESCRIPTION")?.value ?? "").trim().slice(0, 2000) || null,
          rrule: get("RRULE")?.value ?? null,
          exdates: cur.props.filter((p) => p.name === "EXDATE").flatMap((p) => p.value.split(",").map((v) => parseWhen({ ...p, value: v }, fallbackTz)?.at ?? null)).filter((d): d is Date => d !== null),
          recurrenceId: get("RECURRENCE-ID") ? (parseWhen(get("RECURRENCE-ID")!, fallbackTz)?.at ?? null) : null,
          cancelled: get("STATUS")?.value.toUpperCase() === "CANCELLED",
        });
      }
      cur = null;
    } else if (cur) {
      if (line === "BEGIN:VALARM") alarm++;
      else if (line === "END:VALARM") alarm--;
      else if (!alarm) {
        const p = parseLine(line);
        if (p) cur.props.push(p);
      }
    }
  }
  return out;
}

export type ImportResult = { created: number; skipped: number; simplified: number; failed: number };
export const MAX_IMPORT = 500;

/** Local wall clock in the person's zone, the form the event service takes. */
const localOf = (d: Date, tz: string) => {
  const l = DateTime.fromJSDate(d, { zone: tz });
  return { date: l.toISODate()!, time: l.toFormat("HH:mm") };
};

export async function importIcs(ctx: ServiceContext, text: string): Promise<ImportResult> {
  const items = parseIcs(text, ctx.timezone).slice(0, MAX_IMPORT * 3);
  const r: ImportResult = { created: 0, skipped: 0, simplified: 0, failed: 0 };
  const masters = new Map<string, string>(); // uid → the id of the event it became
  const base = items.filter((i) => !i.recurrenceId);
  const changes = items.filter((i) => i.recurrenceId);

  for (const it of base.slice(0, MAX_IMPORT)) {
    if (it.cancelled) {
      r.skipped++;
      continue;
    }
    try {
      const s = localOf(it.start, ctx.timezone);
      const exists = await db.event.findFirst({ where: { userId: ctx.userId, deletedAt: null, title: it.title, startAt: it.start }, select: { id: true } });
      if (exists) {
        masters.set(it.uid, exists.id);
        r.skipped++;
        continue;
      }
      const rule = it.rrule ? parseRRule(it.rrule) : null;
      if (it.rrule && /(BYMONTHDAY|BYSETPOS|BYYEARDAY|BYWEEKNO|BYMONTH|BYHOUR|BYMINUTE)/i.test(it.rrule)) r.simplified++;
      const endLocal = it.end ? localOf(it.allDay ? new Date(it.end.getTime() - 1) : it.end, ctx.timezone) : null;
      const e = await createEvent(
        { ...ctx, actor: "USER" },
        {
          title: it.title,
          start: { date: s.date, time: it.allDay ? null : s.time },
          end: endLocal ? { date: endLocal.date, time: it.allDay ? null : endLocal.time } : null,
          location: it.location,
          description: it.description,
          ...(rule ? { repeat: rule } : {}),
        },
      );
      masters.set(it.uid, e.id);
      r.created++;
      for (const x of it.exdates) {
        const day = DateTime.fromJSDate(x, { zone: ctx.timezone }).toISODate()!;
        await deleteEvent({ ...ctx, actor: "USER" }, e.id, { mode: "this", date: day }).catch(() => undefined);
      }
    } catch {
      r.failed++;
    }
  }

  // single occurrences that were changed on their own in the source calendar
  for (const it of changes) {
    const id = masters.get(it.uid);
    if (!id) continue;
    try {
      const was = DateTime.fromJSDate(it.recurrenceId!, { zone: ctx.timezone }).toISODate()!;
      if (it.cancelled) await deleteEvent({ ...ctx, actor: "USER" }, id, { mode: "this", date: was });
      else {
        const s = localOf(it.start, ctx.timezone);
        await updateEvent({ ...ctx, actor: "USER" }, id, { title: it.title, start: { date: s.date, time: it.allDay ? null : s.time }, location: it.location, description: it.description, ...(it.end && !it.allDay ? { end: localOf(it.end, ctx.timezone) } : {}) }, { mode: "this", date: was });
      }
    } catch {
      r.failed++;
    }
  }
  r.skipped += Math.max(0, base.length - MAX_IMPORT);
  return r;
}
