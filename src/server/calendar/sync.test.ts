import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { NextRequest } from "next/server";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let svc: typeof import("@/server/services/event.service");
let feed: typeof import("./feed");
let imp: typeof import("./import");
let ingest: typeof import("@/server/expenses/ingest");
let ctx: import("@/server/services/context").ServiceContext;
const TZ = "Asia/Amman";
const NOW = new Date("2026-10-08T09:00:00Z");

before(async () => {
  ({ db } = await import("@/server/db/client"));
  svc = await import("@/server/services/event.service");
  feed = await import("./feed");
  imp = await import("./import");
  ingest = await import("@/server/expenses/ingest");
  const u = await db.user.create({ data: { name: "Sync", email: "sync@t.com" } });
  await db.userPreference.create({ data: { userId: u.id, timezone: TZ } });
  ctx = { userId: u.id, timezone: TZ, actor: "USER", now: NOW };
});

const range = { from: DateTime.fromISO("2026-10-01", { zone: TZ }).toJSDate(), to: DateTime.fromISO("2026-12-01", { zone: TZ }).toJSDate() };
const unfold = (ics: string) => ics.replace(/\r\n[ \t]/g, "");

describe("the exported calendar", () => {
  test("a repeating event keeps its wall clock, its cancelled day, its single change and its alarms", async () => {
    const e = await svc.createEvent(ctx, { title: "محاضرة", start: { date: "2026-10-11", time: "10:00" }, durationMinutes: 90, repeat: { freq: "WEEKLY", interval: 1 }, reminderOffsets: [30] });
    await svc.deleteEvent(ctx, e.id, { mode: "this", date: "2026-10-18" });
    await svc.updateEvent(ctx, e.id, { start: { date: "2026-10-26", time: "12:00" }, title: "محاضرة (منقولة)" }, { mode: "this", date: "2026-10-25" });
    await svc.createEvent(ctx, { title: "غدا", start: { date: "2026-10-14", time: "13:00" } });
    const ics = unfold(await feed.calendarIcs(ctx.userId, NOW));
    assert.match(ics, /DTSTART;TZID=Asia\/Amman:20261011T100000\r\nDTEND;TZID=Asia\/Amman:20261011T113000/);
    assert.match(ics, /RRULE:FREQ=WEEKLY/);
    assert.match(ics, /EXDATE;TZID=Asia\/Amman:20261018T100000/, "the cancelled day");
    assert.match(ics, /RECURRENCE-ID;TZID=Asia\/Amman:20261025T100000\r\nDTSTART;TZID=Asia\/Amman:20261026T120000/, "the moved day is its own VEVENT of the same series");
    assert.match(ics, new RegExp(`UID:${e.id}@nova`));
    assert.equal((ics.match(/BEGIN:VALARM/g) ?? []).length >= 3, true);
    assert.match(ics, /TRIGGER:-PT30M/);
    assert.match(ics, /SUMMARY:غدا/);
    assert.match(ics, /DTSTART:20261014T100000Z/, "a one-off event stays in UTC");
  });
  test("another person's events are never in it", async () => {
    const o = await db.user.create({ data: { name: "O", email: "sync-o@t.com" } });
    assert.doesNotMatch(await feed.calendarIcs(o.id, NOW), /محاضرة/);
  });
});

describe("importing a calendar file", () => {
  const FILE = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Google Inc//Google Calendar//EN",
    "BEGIN:VEVENT", "UID:gcal-1@google.com", "DTSTART;TZID=Asia/Amman:20261014T180000", "DTEND;TZID=Asia/Amman:20261014T190000", "SUMMARY:Dinner at Hashem\\, Amman", "LOCATION:Hashem Restaurant", "DESCRIPTION:Bring the\\nbook", "BEGIN:VALARM", "TRIGGER:-PT15M", "ACTION:DISPLAY", "END:VALARM", "END:VEVENT",
    "BEGIN:VEVENT", "UID:gcal-2@google.com", "DTSTART;VALUE=DATE:20261020", "DTEND;VALUE=DATE:20261022", "SUMMARY:Trip to Aqaba", "END:VEVENT",
    "BEGIN:VEVENT", "UID:gcal-3@google.com", "DTSTART:20261011T070000Z", "DTEND:20261011T083000Z", "RRULE:FREQ=WEEKLY;COUNT=4", "EXDATE:20261018T070000Z", "SUMMARY:Gym session with a very long title that the exporter had to fold over ", " two lines", "END:VEVENT",
    "BEGIN:VEVENT", "UID:gcal-3@google.com", "RECURRENCE-ID:20261025T070000Z", "DTSTART:20261026T150000Z", "DTEND:20261026T163000Z", "SUMMARY:Gym session moved", "END:VEVENT",
    "BEGIN:VEVENT", "UID:gcal-4@google.com", "DTSTART:20261012T100000Z", "SUMMARY:Cancelled thing", "STATUS:CANCELLED", "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  test("it reads the parts: zones, all-day dates (end exclusive), folded lines, escapes, rules, exceptions", () => {
    const items = imp.parseIcs(FILE, TZ);
    assert.equal(items.length, 5);
    const dinner = items[0];
    assert.deepEqual([dinner.title, dinner.location, dinner.description, dinner.start.toISOString(), dinner.allDay], ["Dinner at Hashem, Amman", "Hashem Restaurant", "Bring the\nbook", "2026-10-14T15:00:00.000Z", false]);
    assert.equal(items[1].allDay, true);
    assert.equal(items[2].title, "Gym session with a very long title that the exporter had to fold over two lines");
    assert.deepEqual([items[2].rrule, items[2].exdates.length], ["FREQ=WEEKLY;COUNT=4", 1]);
    assert.equal(items[3].recurrenceId?.toISOString(), "2026-10-25T07:00:00.000Z");
    assert.equal(items[4].cancelled, true);
  });
  test("everything lands: one-offs, the all-day span, the series with its cancelled and moved days; a second import adds nothing", async () => {
    const r = await imp.importIcs(ctx, FILE);
    assert.deepEqual([r.created, r.failed], [3, 0]);
    const all = await svc.listEvents(ctx, range);
    const day = (title: string) => all.filter((e) => e.title.startsWith(title)).map((e) => `${e.start.date} ${e.start.time ?? "all-day"}`);
    assert.deepEqual(day("Dinner"), ["2026-10-14 18:00"]);
    assert.deepEqual(day("Trip"), ["2026-10-20 all-day"]);
    assert.equal(all.find((e) => e.title === "Trip to Aqaba")?.end?.date, "2026-10-21", "the exclusive end date became the last day");
    assert.deepEqual(day("Gym"), ["2026-10-11 10:00", "2026-10-26 18:00", "2026-11-01 10:00"], "Sun 11, [18 cancelled], [25 moved to Mon 26 at 18:00], Sun Nov 1 = the 4th and last");
    assert.equal(all.some((e) => e.title === "Cancelled thing"), false);
    const again = await imp.importIcs(ctx, FILE);
    assert.equal(again.created, 0);
    assert.ok(again.skipped >= 3);
  });
  test("what is not a calendar is harmless", async () => {
    assert.deepEqual(await imp.importIcs(ctx, "this is not a calendar"), { created: 0, skipped: 0, simplified: 0, failed: 0 });
    assert.deepEqual(imp.parseIcs("BEGIN:VEVENT\r\nSUMMARY:no start\r\nEND:VEVENT", TZ), []);
  });
});

describe("the private feed address", () => {
  test("a calendar key opens the feed, only the feed; an SMS key does not; a revoked key stops working", async () => {
    const cal = await ingest.createIngestToken(ctx.userId, "Google", "calendar");
    const sms = await ingest.createIngestToken(ctx.userId, "Phone", "sms");
    assert.match(cal.token, /^oplc_/);
    assert.match(sms.token, /^oplx_/);
    assert.ok(await ingest.userForToken(cal.token, "calendar"));
    assert.equal(await ingest.userForToken(cal.token, "sms"), null, "a calendar key can't send bank texts");
    assert.equal(await ingest.userForToken(sms.token, "calendar"), null, "a bank-text key can't read the calendar");
    assert.deepEqual((await ingest.listIngestTokens(ctx.userId, "calendar")).map((k) => k.name), ["Google"]);

    const { GET } = await import("@/app/api/calendar/feed/[token]/route");
    const call = (token: string, ip = "203.0.113.9") => GET(new NextRequest(`http://localhost/api/calendar/feed/${token}`, { headers: { "x-forwarded-for": ip } }), { params: Promise.resolve({ token }) } as never);
    const ok = await call(`${cal.token}.ics`);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get("content-type") ?? "", /text\/calendar/);
    assert.match(await ok.text(), /BEGIN:VCALENDAR[\s\S]*Dinner at Hashem/);
    assert.equal((await call(`${sms.token}.ics`)).status, 404);
    assert.equal((await call("oplc_nonsense.ics")).status, 404);
    await ingest.revokeIngestToken(ctx.userId, cal.id);
    assert.equal((await call(`${cal.token}.ics`)).status, 404);
  });
});
