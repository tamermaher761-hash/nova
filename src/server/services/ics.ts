import { DateTime } from "luxon";

/**
 * Calendar export (iCalendar / .ics) — opens in Apple Calendar, Google Calendar, Outlook… Pure text → text.
 * One-off events are written in UTC ("Z"), all-day events as dates. A repeating event is written on the wall clock of its own
 * time zone (DTSTART;TZID=…) so «every Sunday 10:00» stays 10:00 after a daylight-saving change; cancelled occurrences become
 * EXDATE, single changed ones become their own VEVENT with RECURRENCE-ID. Reminders are written as alarms.
 */
export type IcsEvent = {
  id: string;
  title: string;
  startAt: Date;
  endAt: Date | null;
  allDay: boolean;
  location?: string | null;
  description?: string | null;
  rrule?: string | null;
  status?: string;
  timezone?: string;
  /** Occurrences of a repeating event that were cancelled (their original start). */
  exdates?: Date[];
  /** Minutes before the start to alert (VALARM). */
  alarms?: number[];
  /** This VEVENT replaces ONE occurrence of the series with this `id`: the occurrence's original start. */
  recurrenceId?: Date;
};

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const dateOnly = (d: Date, tz: string) => {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d); // YYYY-MM-DD
  return p.replace(/-/g, "");
};

/** RFC 5545 line folding: ≤ 75 octets per line, continuation lines start with a space. */
export function fold(line: string): string[] {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.map((l, i) => (i ? ` ${l}` : l));
}

const local = (d: Date, tz: string) => DateTime.fromJSDate(d, { zone: tz }).toFormat("yyyyLLdd'T'HHmmss");
/** `NAME;TZID=zone:wall-clock`, or plain UTC (`NAME:…Z`) when the zone is UTC. */
const at = (name: string, d: Date, tz: string) => (tz === "UTC" ? `${name}:${stamp(d)}` : `${name};TZID=${tz}:${local(d, tz)}`);

export function buildIcs(events: IcsEvent[], opts: { name?: string; now?: Date } = {}): string {
  const now = opts.now ?? new Date();
  const lines: string[] = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Oplex//Personal assistant//AR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${esc(opts.name ?? "Oplex")}`];
  for (const e of events) {
    const tz = e.timezone ?? "UTC";
    const series = Boolean(e.rrule) || Boolean(e.recurrenceId); // on the wall clock of its zone (UTC stays UTC)
    lines.push("BEGIN:VEVENT", `UID:${e.id}@nova`, `DTSTAMP:${stamp(now)}`);
    if (e.recurrenceId) lines.push(e.allDay ? `RECURRENCE-ID;VALUE=DATE:${dateOnly(e.recurrenceId, tz)}` : at("RECURRENCE-ID", e.recurrenceId, tz));
    if (e.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${dateOnly(e.startAt, tz)}`);
      const end = e.endAt ? new Date(e.endAt.getTime() + 86_400_000) : new Date(e.startAt.getTime() + 86_400_000); // DTEND is exclusive for dates
      lines.push(`DTEND;VALUE=DATE:${dateOnly(end, tz)}`);
    } else if (series) {
      lines.push(at("DTSTART", e.startAt, tz), at("DTEND", e.endAt ?? new Date(e.startAt.getTime() + 3_600_000), tz));
    } else {
      lines.push(`DTSTART:${stamp(e.startAt)}`, `DTEND:${stamp(e.endAt ?? new Date(e.startAt.getTime() + 3_600_000))}`);
    }
    lines.push(`SUMMARY:${esc(e.title)}`);
    if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
    if (e.rrule) lines.push(`RRULE:${e.rrule.replace(/^RRULE:/, "")}`);
    for (const x of e.exdates ?? []) lines.push(e.allDay ? `EXDATE;VALUE=DATE:${dateOnly(x, tz)}` : at("EXDATE", x, tz));
    if (e.status === "CANCELLED") lines.push("STATUS:CANCELLED");
    if (!e.allDay) for (const m of e.alarms ?? []) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(e.title)}`, `TRIGGER:-PT${Math.max(0, Math.round(m))}M`, "END:VALARM");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.flatMap(fold).join("\r\n") + "\r\n";
}
