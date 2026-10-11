import { DateTime, IANAZone } from "luxon";

/**
 * Time & timezone utilities — the single place where Oplex converts between
 * "what the user means" (local wall-clock in their IANA timezone) and
 * "what we store" (UTC instants).
 *
 * Rules:
 *  1. The server's own timezone is NEVER used. Every function takes `tz`.
 *  2. The LLM never produces UTC instants. It produces local date/time parts
 *     (e.g. { date: "2026-10-11", time: "14:00" }) and we convert here.
 *  3. Ambiguity is returned to the caller, never silently guessed.
 */

export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7; // ISO: 1 = Monday … 7 = Sunday

export function assertValidTimezone(tz: string): string {
  if (!IANAZone.isValidZone(tz)) throw new Error(`Invalid IANA timezone: ${tz}`);
  return tz;
}

export function nowIn(tz: string, now: Date = new Date()): DateTime {
  return DateTime.fromJSDate(now, { zone: assertValidTimezone(tz) });
}

export type LocalToUtcResult =
  | { ok: true; utc: Date; local: string }
  | { ok: false; reason: "INVALID_DATE" | "INVALID_TIME" | "NONEXISTENT_LOCAL_TIME" };

/**
 * Converts a local wall-clock date (+ optional "HH:mm") in `tz` to a UTC Date.
 * Detects DST gaps (local times that don't exist) instead of silently shifting.
 */
export function localToUtc(date: string, time: string | null, tz: string): LocalToUtcResult {
  assertValidTimezone(tz);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, reason: "INVALID_DATE" };
  if (time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { ok: false, reason: "INVALID_TIME" };

  const iso = time ? `${date}T${time}` : `${date}T00:00`;
  const dt = DateTime.fromISO(iso, { zone: tz });
  if (!dt.isValid) return { ok: false, reason: "INVALID_DATE" };

  // In a DST gap Luxon moves the time forward; detect by round-tripping.
  if (time && dt.toFormat("HH:mm") !== time) return { ok: false, reason: "NONEXISTENT_LOCAL_TIME" };

  return { ok: true, utc: dt.toUTC().toJSDate(), local: dt.toISO()! };
}

export type WeekdayResolution =
  | { kind: "resolved"; date: string }
  | { kind: "ambiguous"; candidates: [string, string]; reason: "SAME_WEEKDAY_AS_TODAY" };

/**
 * "Sunday" → which Sunday?
 *  - If today is not that weekday → the next upcoming one.
 *  - If today IS that weekday:
 *      • with a time still in the future today → ambiguous (today vs next week)
 *      • with a time already passed today       → next week
 *      • without a time                         → ambiguous
 * The caller (AI agent) asks the user when ambiguous.
 */
export function resolveWeekday(
  weekday: Weekday,
  tz: string,
  opts: { now?: Date; time?: string | null } = {},
): WeekdayResolution {
  const today = nowIn(tz, opts.now).startOf("day");
  const diff = (weekday - today.weekday + 7) % 7;

  if (diff !== 0) return { kind: "resolved", date: today.plus({ days: diff }).toISODate()! };

  const todayIso = today.toISODate()!;
  const nextWeekIso = today.plus({ days: 7 }).toISODate()!;

  if (opts.time) {
    const conv = localToUtc(todayIso, opts.time, tz);
    const nowMs = (opts.now ?? new Date()).getTime();
    if (conv.ok && conv.utc.getTime() <= nowMs) return { kind: "resolved", date: nextWeekIso };
  }
  return { kind: "ambiguous", candidates: [todayIso, nextWeekIso], reason: "SAME_WEEKDAY_AS_TODAY" };
}

/** Minutes since local midnight for an instant in `tz`. */
export function localMinuteOfDay(instant: Date, tz: string): number {
  const dt = DateTime.fromJSDate(instant, { zone: tz });
  return dt.hour * 60 + dt.minute;
}

/** True if `instant` falls inside quiet hours (window may wrap midnight, e.g. 23:00–08:00). */
export function isInQuietHours(instant: Date, tz: string, startMinute: number, endMinute: number): boolean {
  if (startMinute === endMinute) return false;
  const m = localMinuteOfDay(instant, tz);
  return startMinute < endMinute ? m >= startMinute && m < endMinute : m >= startMinute || m < endMinute;
}

/**
 * If `instant` is in quiet hours, returns the first moment after they end
 * (local time in `tz`); otherwise returns `instant` unchanged.
 * Used by the follow-up scheduler so Oplex never pings at 3 AM.
 */
export function shiftOutOfQuietHours(instant: Date, tz: string, startMinute: number, endMinute: number): Date {
  if (!isInQuietHours(instant, tz, startMinute, endMinute)) return instant;
  const local = DateTime.fromJSDate(instant, { zone: tz });
  let end = local.startOf("day").plus({ minutes: endMinute });
  if (end <= local) end = end.plus({ days: 1 });
  return end.toUTC().toJSDate();
}

/** [start, end) of the local calendar day containing `now`, as UTC Dates. */
export function localDayRange(tz: string, now: Date = new Date(), offsetDays = 0): { start: Date; end: Date } {
  const start = nowIn(tz, now).startOf("day").plus({ days: offsetDays });
  return { start: start.toUTC().toJSDate(), end: start.plus({ days: 1 }).toUTC().toJSDate() };
}

/** Local "YYYY-MM-DD" and "HH:mm" parts of an instant in `tz` (for forms). */
export function utcToLocalParts(instant: Date, tz: string): { date: string; time: string } {
  const dt = DateTime.fromJSDate(instant, { zone: tz });
  return { date: dt.toISODate()!, time: dt.toFormat("HH:mm") };
}

/** Last millisecond of a local day — date-only deadlines mean "by the end of that day". */
export function endOfLocalDayUtc(date: string, tz: string): Date | null {
  const dt = DateTime.fromISO(date, { zone: assertValidTimezone(tz) });
  return dt.isValid ? dt.endOf("day").toUTC().toJSDate() : null;
}
