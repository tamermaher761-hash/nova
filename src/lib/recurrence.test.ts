import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { countBefore, describeRepeat, formatRRule, lastDay, nextOccurrence, normalizeRepeat, occurrences, parseRRule, type Repeat } from "./recurrence";

const TZ = "Asia/Amman";
const day = (d: Date, tz = TZ) => DateTime.fromJSDate(d, { zone: tz }).toFormat("yyyy-MM-dd HH:mm");
const list = (start: { date: string; time: string | null }, r: Repeat, from: string, to: string, tz = TZ) =>
  occurrences(start, tz, r, { from: DateTime.fromISO(from, { zone: tz }).toJSDate(), to: DateTime.fromISO(to, { zone: tz }).toJSDate() }).map((d) => day(d, tz));

describe("the rule as text", () => {
  test("RFC 5545 in and out; junk is refused; COUNT wins over UNTIL", () => {
    const r = parseRRule("FREQ=WEEKLY;INTERVAL=2;BYDAY=TH,SU;UNTIL=20261231");
    assert.deepEqual(r, { freq: "WEEKLY", interval: 2, byDay: ["TH", "SU"].sort((a, b) => ["MO", "TU", "WE", "TH", "FR", "SA", "SU"].indexOf(a) - ["MO", "TU", "WE", "TH", "FR", "SA", "SU"].indexOf(b)), until: "2026-12-31" });
    assert.equal(formatRRule(r!), "FREQ=WEEKLY;INTERVAL=2;BYDAY=TH,SU;UNTIL=20261231");
    assert.equal(parseRRule("FREQ=NEVER"), null);
    assert.equal(parseRRule(null), null);
    assert.equal(parseRRule("FREQ=DAILY;COUNT=5;UNTIL=20270101")?.until, undefined);
    assert.equal(normalizeRepeat({ freq: "DAILY", interval: 0, count: 99999 })?.count, 1000);
    assert.equal(normalizeRepeat({ freq: "YEARLY" as never, interval: -3 })?.interval, 1);
    assert.equal(normalizeRepeat({ freq: "BAD" as never }), null);
  });
});

describe("expanding a repeat", () => {
  test("daily, every 3 days, a window in the middle of a long series", () => {
    assert.deepEqual(list({ date: "2026-10-01", time: "10:00" }, { freq: "DAILY", interval: 1 }, "2026-10-03", "2026-10-06"), ["2026-10-03 10:00", "2026-10-04 10:00", "2026-10-05 10:00"]);
    assert.deepEqual(list({ date: "2026-10-01", time: "10:00" }, { freq: "DAILY", interval: 3 }, "2026-10-01", "2026-10-12"), ["2026-10-01 10:00", "2026-10-04 10:00", "2026-10-07 10:00", "2026-10-10 10:00"]);
    // far in the future: still instant and still right
    assert.deepEqual(list({ date: "2026-01-01", time: "08:30" }, { freq: "DAILY", interval: 7 }, "2030-03-01", "2030-03-20"), ["2030-03-07 08:30", "2030-03-14 08:30"]);
  });
  test("weekly on chosen days (Sun + Thu), every other week", () => {
    const r: Repeat = { freq: "WEEKLY", interval: 1, byDay: ["TH", "SU"] };
    // 2026-10-11 is a Sunday
    assert.deepEqual(list({ date: "2026-10-11", time: "09:00" }, r, "2026-10-11", "2026-10-26"), ["2026-10-11 09:00", "2026-10-15 09:00", "2026-10-18 09:00", "2026-10-22 09:00", "2026-10-25 09:00"]);
    // weeks start on Monday: the first week holds Sun 11 (Thu 8 is before the start), the next one counted is the week of Mon 19
    assert.deepEqual(list({ date: "2026-10-11", time: "09:00" }, { ...r, interval: 2 }, "2026-10-11", "2026-11-10"), ["2026-10-11 09:00", "2026-10-22 09:00", "2026-10-25 09:00", "2026-11-05 09:00", "2026-11-08 09:00"]);
  });
  test("weekly without days means the weekday of the first occurrence; nothing before the first one", () => {
    assert.deepEqual(list({ date: "2026-10-14", time: "18:00" }, { freq: "WEEKLY", interval: 1 }, "2026-10-01", "2026-11-05"), ["2026-10-14 18:00", "2026-10-21 18:00", "2026-10-28 18:00", "2026-11-04 18:00"]);
    // a start on a Sunday with BYDAY=MO,SU: Monday of that week is BEFORE the start and must not appear
    assert.deepEqual(list({ date: "2026-10-11", time: "09:00" }, { freq: "WEEKLY", interval: 1, byDay: ["MO", "SU"] }, "2026-10-05", "2026-10-20"), ["2026-10-11 09:00", "2026-10-12 09:00", "2026-10-18 09:00", "2026-10-19 09:00"]);
  });
  test("monthly keeps the day (31st → last day of shorter months), yearly keeps the date", () => {
    assert.deepEqual(list({ date: "2026-01-31", time: "12:00" }, { freq: "MONTHLY", interval: 1 }, "2026-01-01", "2026-05-01"), ["2026-01-31 12:00", "2026-02-28 12:00", "2026-03-31 12:00", "2026-04-30 12:00"]);
    assert.deepEqual(list({ date: "2024-02-29", time: "12:00" }, { freq: "YEARLY", interval: 1 }, "2024-01-01", "2028-12-31"), ["2024-02-29 12:00", "2025-02-28 12:00", "2026-02-28 12:00", "2027-02-28 12:00", "2028-02-29 12:00"]);
  });
  test("COUNT and UNTIL end the series", () => {
    assert.equal(list({ date: "2026-10-01", time: "10:00" }, { freq: "DAILY", interval: 1, count: 4 }, "2026-09-01", "2027-01-01").length, 4);
    assert.deepEqual(list({ date: "2026-10-01", time: "10:00" }, { freq: "DAILY", interval: 1, until: "2026-10-03" }, "2026-09-01", "2027-01-01"), ["2026-10-01 10:00", "2026-10-02 10:00", "2026-10-03 10:00"]);
    // COUNT is counted from the first one even when the window is later
    assert.deepEqual(list({ date: "2026-10-01", time: "10:00" }, { freq: "DAILY", interval: 1, count: 5 }, "2026-10-04", "2026-10-30"), ["2026-10-04 10:00", "2026-10-05 10:00"]);
  });
  test("the wall clock holds across daylight saving (Berlin, last Sunday of March)", () => {
    const r: Repeat = { freq: "DAILY", interval: 1 };
    assert.deepEqual(list({ date: "2026-03-27", time: "10:00" }, r, "2026-03-27", "2026-04-01", "Europe/Berlin"), ["2026-03-27 10:00", "2026-03-28 10:00", "2026-03-29 10:00", "2026-03-30 10:00", "2026-03-31 10:00"]);
  });
  test("all-day events repeat too, and a bad start gives nothing instead of a crash", () => {
    assert.equal(list({ date: "2026-10-01", time: null }, { freq: "WEEKLY", interval: 1 }, "2026-10-01", "2026-10-30").length, 5); // Thursdays: 1, 8, 15, 22, 29
    assert.deepEqual(occurrences({ date: "nonsense", time: null }, TZ, { freq: "DAILY", interval: 1 }, { from: new Date(0), to: new Date() }), []);
  });
});

describe("questions about a series", () => {
  const start = { date: "2026-10-04", time: "10:00" }; // a Sunday
  const weekly: Repeat = { freq: "WEEKLY", interval: 1 };
  test("the next occurrence, and none once it has ended", () => {
    assert.equal(day(nextOccurrence(start, TZ, weekly, new Date("2026-10-12T00:00:00Z"))!), "2026-10-18 10:00");
    assert.equal(nextOccurrence(start, TZ, { ...weekly, count: 2 }, new Date("2026-12-01T00:00:00Z")), null);
  });
  test("how many are used up before a date, and the last day of a bounded series", () => {
    assert.equal(countBefore(start, TZ, weekly, DateTime.fromISO("2026-10-25T00:00", { zone: TZ }).toJSDate()), 3);
    assert.equal(lastDay(start, TZ, { ...weekly, count: 3 }), "2026-10-18");
    assert.equal(lastDay(start, TZ, { ...weekly, until: "2026-12-31" }), "2026-12-31");
    assert.equal(lastDay(start, TZ, weekly), null);
  });
  test("described in words", () => {
    assert.equal(describeRepeat({ freq: "DAILY", interval: 1 }), "كل يوم");
    assert.equal(describeRepeat({ freq: "WEEKLY", interval: 2, byDay: ["SU", "TH"] }), "كل أسبوعين (الأحد و الخميس)".replace("و ", "و"));
    assert.equal(describeRepeat({ freq: "WEEKLY", interval: 1 }, "ar", start, TZ), "كل أسبوع (الأحد)");
    assert.equal(describeRepeat({ freq: "MONTHLY", interval: 1, count: 6 }, "en"), "Every month · 6 times");
  });
});
