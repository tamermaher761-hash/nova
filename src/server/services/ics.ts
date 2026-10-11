/**
 * Calendar export (iCalendar / .ics) — opens in Apple Calendar, Google Calendar, Outlook… Pure text → text.
 * Times are written in UTC ("Z"), all-day events as dates, recurring events keep their RRULE.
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

export function buildIcs(events: IcsEvent[], opts: { name?: string; now?: Date } = {}): string {
  const now = opts.now ?? new Date();
  const lines: string[] = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Oplex//Personal assistant//AR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${esc(opts.name ?? "Oplex")}`];
  for (const e of events) {
    const tz = e.timezone ?? "UTC";
    lines.push("BEGIN:VEVENT", `UID:${e.id}@nova`, `DTSTAMP:${stamp(now)}`);
    if (e.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${dateOnly(e.startAt, tz)}`);
      const end = e.endAt ? new Date(e.endAt.getTime() + 86_400_000) : new Date(e.startAt.getTime() + 86_400_000); // DTEND is exclusive for dates
      lines.push(`DTEND;VALUE=DATE:${dateOnly(end, tz)}`);
    } else {
      lines.push(`DTSTART:${stamp(e.startAt)}`, `DTEND:${stamp(e.endAt ?? new Date(e.startAt.getTime() + 3_600_000))}`);
    }
    lines.push(`SUMMARY:${esc(e.title)}`);
    if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
    if (e.rrule) lines.push(`RRULE:${e.rrule.replace(/^RRULE:/, "")}`);
    if (e.status === "CANCELLED") lines.push("STATUS:CANCELLED");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.flatMap(fold).join("\r\n") + "\r\n";
}
