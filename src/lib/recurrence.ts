import { DateTime } from "luxon";

/**
 * Repeating events: «every Sunday», «every day for 10 times», «every 2 weeks on Sun and Thu until 31 Dec».
 * The rule is stored as an RFC 5545 string (FREQ / INTERVAL / BYDAY / COUNT / UNTIL: the part every calendar understands) and expanded
 * on the fly. Everything is computed on the WALL CLOCK of the event's own time zone, so «every day at 10:00» stays 10:00 across daylight
 * saving changes. Pure functions: easy to test and nothing to migrate when the rule changes.
 */
export const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export type Freq = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
export type Repeat = {
  freq: Freq;
  interval: number;
  /** WEEKLY only: which days (default: the day of the first occurrence). */
  byDay?: Weekday[];
  /** Total number of occurrences (including the first). */
  count?: number;
  /** Last day (local YYYY-MM-DD, inclusive). */
  until?: string;
};

const FREQS: Freq[] = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"];
const MAX_COUNT = 1000;
const MAX_ITER = 4000; // a hard stop: no rule can make a request run away

export function parseRRule(rule: string | null | undefined): Repeat | null {
  if (!rule) return null;
  const parts = Object.fromEntries(
    rule
      .replace(/^RRULE:/i, "")
      .split(";")
      .map((p) => p.split("=") as [string, string])
      .filter((p) => p.length === 2),
  ) as Record<string, string>;
  const freq = parts.FREQ?.toUpperCase() as Freq;
  if (!FREQS.includes(freq)) return null;
  const interval = Math.max(1, Math.min(99, Number(parts.INTERVAL) || 1));
  const byDay = parts.BYDAY
    ? (parts.BYDAY.split(",").map((d) => d.replace(/^[+-]?\d+/, "").toUpperCase()).filter((d): d is Weekday => (WEEKDAYS as readonly string[]).includes(d)) as Weekday[])
    : undefined;
  const count = parts.COUNT ? Math.max(1, Math.min(MAX_COUNT, Number(parts.COUNT) || 1)) : undefined;
  let until: string | undefined;
  if (parts.UNTIL) {
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(parts.UNTIL);
    if (m) until = `${m[1]}-${m[2]}-${m[3]}`;
  }
  return { freq, interval, ...(byDay?.length && freq === "WEEKLY" ? { byDay: sortDays(byDay) } : {}), ...(count ? { count } : {}), ...(until && !count ? { until } : {}) };
}

const sortDays = (d: Weekday[]) => [...new Set(d)].sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b));

export function formatRRule(r: Repeat): string {
  const out = [`FREQ=${r.freq}`];
  if (r.interval > 1) out.push(`INTERVAL=${r.interval}`);
  if (r.freq === "WEEKLY" && r.byDay?.length) out.push(`BYDAY=${sortDays(r.byDay).join(",")}`);
  if (r.count) out.push(`COUNT=${r.count}`);
  else if (r.until) out.push(`UNTIL=${r.until.replaceAll("-", "")}`);
  return out.join(";");
}

/** Cleans a rule that came from outside (the AI, a form, a file): a valid, bounded Repeat, or null. */
export function normalizeRepeat(r: Partial<Repeat> | null | undefined): Repeat | null {
  if (!r || !r.freq || !FREQS.includes(r.freq)) return null;
  const interval = Math.max(1, Math.min(99, Math.floor(Number(r.interval) || 1)));
  const byDay = r.freq === "WEEKLY" && r.byDay?.length ? sortDays(r.byDay.filter((d) => (WEEKDAYS as readonly string[]).includes(d))) : undefined;
  const count = r.count ? Math.max(1, Math.min(MAX_COUNT, Math.floor(r.count))) : undefined;
  const until = !count && r.until && /^\d{4}-\d{2}-\d{2}$/.test(r.until) ? r.until : undefined;
  return { freq: r.freq, interval, ...(byDay?.length ? { byDay } : {}), ...(count ? { count } : {}), ...(until ? { until } : {}) };
}

/** Local wall-clock start of the first occurrence. */
type Base = { date: string; time: string | null };

function baseOf(b: Base, tz: string): DateTime {
  return DateTime.fromISO(`${b.date}T${b.time ?? "00:00"}`, { zone: tz });
}

/** Every occurrence start (local wall clock), in order, from the first one on. Infinite unless the rule is bounded. */
function* walk(base: DateTime, r: Repeat, from: number): Generator<DateTime> {
  const n = r.interval;
  const at = DateTime.fromMillis(from, { zone: base.zone });
  const week0 = base.startOf("week"); // Monday
  // jump close to `from` when the rule has no COUNT (a COUNT has to be counted from the first one)
  const jump = (unit: "days" | "weeks" | "months" | "years") => (r.count ? 0 : Math.max(0, Math.floor(at.diff(unit === "weeks" ? week0 : base, unit)[unit] / n) - 1));
  if (r.freq === "DAILY") {
    for (let p = jump("days"); ; p++) yield base.plus({ days: p * n });
  } else if (r.freq === "WEEKLY") {
    const days = (r.byDay?.length ? r.byDay : [WEEKDAYS[base.weekday - 1]]).map((d) => WEEKDAYS.indexOf(d) + 1).sort((a, b) => a - b);
    for (let p = jump("weeks"); ; p++) {
      const anchor = week0.plus({ weeks: p * n });
      for (const wd of days) {
        const d = anchor.plus({ days: wd - 1 }).set({ hour: base.hour, minute: base.minute });
        if (d >= base) yield d;
      }
    }
  } else if (r.freq === "MONTHLY") {
    for (let p = jump("months"); ; p++) yield base.plus({ months: p * n });
  } else {
    for (let p = jump("years"); ; p++) yield base.plus({ years: p * n });
  }
}

/**
 * The occurrences whose START lies in [from, to), as UTC instants. `limit` caps the answer.
 * (To list the occurrences that merely overlap a range, widen `from` by the event's length.)
 */
export function occurrences(start: Base, tz: string, r: Repeat, range: { from: Date; to: Date }, limit = 500): Date[] {
  const base = baseOf(start, tz);
  if (!base.isValid) return [];
  const out: Date[] = [];
  const untilEnd = r.until ? DateTime.fromISO(r.until, { zone: tz }).endOf("day").toMillis() : Infinity;
  let counted = 0;
  let guard = 0;
  for (const d of walk(base, r, range.from.getTime())) {
    if (++guard > MAX_ITER) break;
    const ms = d.toMillis();
    if (ms > untilEnd) break;
    counted++;
    if (r.count && counted > r.count) break;
    if (ms >= range.to.getTime()) break;
    if (ms >= range.from.getTime()) {
      out.push(d.toUTC().toJSDate());
      if (out.length >= limit) break;
    }
  }
  return out;
}

/** The first occurrence that starts at or after `after` (null when the series has ended). */
export function nextOccurrence(start: Base, tz: string, r: Repeat, after: Date): Date | null {
  return occurrences(start, tz, r, { from: after, to: new Date(after.getTime() + 8 * 366 * 86_400_000) }, 1)[0] ?? null;
}

/** Number of occurrences that start before `before` (to know how many of a COUNT are used up). */
export function countBefore(start: Base, tz: string, r: Repeat, before: Date): number {
  const open: Repeat = { ...r, count: undefined, until: undefined };
  return occurrences(start, tz, open, { from: new Date(0), to: before }, MAX_COUNT).length;
}

/** The last day of the series (local YYYY-MM-DD) when the rule is bounded; null when it never ends. */
export function lastDay(start: Base, tz: string, r: Repeat): string | null {
  if (r.until) return r.until;
  if (!r.count) return null;
  const all = occurrences(start, tz, r, { from: new Date(0), to: new Date(8_640_000_000_000_000) }, MAX_COUNT);
  const last = all[all.length - 1];
  return last ? DateTime.fromJSDate(last, { zone: tz }).toISODate() : null;
}

const AR_DAY: Record<Weekday, string> = { MO: "الاثنين", TU: "الثلاثاء", WE: "الأربعاء", TH: "الخميس", FR: "الجمعة", SA: "السبت", SU: "الأحد" };
const EN_DAY: Record<Weekday, string> = { MO: "Mon", TU: "Tue", WE: "Wed", TH: "Thu", FR: "Fri", SA: "Sat", SU: "Sun" };

/** «كل أسبوع (الأحد والخميس) حتى 31 كانون الأول» in words. */
export function describeRepeat(r: Repeat, locale: "ar" | "en" = "ar", base?: Base, tz = "UTC"): string {
  const ar = locale === "ar";
  const n = r.interval;
  const unit = {
    DAILY: ar ? (n === 1 ? "يوم" : n === 2 ? "يومين" : `${n} أيام`) : n === 1 ? "day" : `${n} days`,
    WEEKLY: ar ? (n === 1 ? "أسبوع" : n === 2 ? "أسبوعين" : `${n} أسابيع`) : n === 1 ? "week" : `${n} weeks`,
    MONTHLY: ar ? (n === 1 ? "شهر" : n === 2 ? "شهرين" : `${n} شهور`) : n === 1 ? "month" : `${n} months`,
    YEARLY: ar ? (n === 1 ? "سنة" : n === 2 ? "سنتين" : `${n} سنين`) : n === 1 ? "year" : `${n} years`,
  }[r.freq];
  let s = ar ? `كل ${unit}` : `Every ${unit}`;
  const days = r.freq === "WEEKLY" ? (r.byDay?.length ? r.byDay : base ? [WEEKDAYS[baseOf(base, tz).weekday - 1]] : []) : [];
  if (days.length) s += ar ? ` (${days.map((d) => AR_DAY[d]).join(" و")})` : ` (${days.map((d) => EN_DAY[d]).join(", ")})`;
  if (r.count) s += ar ? ` · ${r.count} مرات` : ` · ${r.count} times`;
  else if (r.until) s += ar ? ` · حتى ${r.until}` : ` · until ${r.until}`;
  return s;
}
