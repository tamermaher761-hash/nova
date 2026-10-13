import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { setupTestDatabase } from "@/test/db";
import { NotFoundError, ValidationError } from "@/server/errors";
import type { ServiceContext as Ctx } from "./context";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let svc: typeof import("./event.service");
let planner: typeof import("@/server/followups/planner");

const NOW = new Date("2026-10-08T09:00:00Z"); // Thu 12:00 Amman
const TZ = "Asia/Amman";
let me: Ctx;

before(async () => {
  ({ db } = await import("@/server/db/client"));
  svc = await import("./event.service");
  planner = await import("@/server/followups/planner");
  const a = await db.user.create({ data: { name: "Me", email: "series@e.com" } });
  me = { userId: a.id, timezone: TZ, actor: "USER", now: NOW };
});

const range = (from: string, to: string) => ({ from: DateTime.fromISO(from, { zone: TZ }).toJSDate(), to: DateTime.fromISO(to, { zone: TZ }).toJSDate() });
const days = async (title: string, from = "2026-10-08", to = "2026-11-09") => (await svc.listEvents(me, range(from, to))).filter((e) => e.title === title).map((e) => `${e.start.date} ${e.start.time}`);
// 2026-10-11 is a Sunday
const weekly = (title: string, extra: Record<string, unknown> = {}) => svc.createEvent(me, { title, start: { date: "2026-10-11", time: "10:00" }, durationMinutes: 90, repeat: { freq: "WEEKLY", interval: 1 }, ...extra });

describe("a repeating event", () => {
  test("is one row that shows up on every occurrence, with its rule in words", async () => {
    const e = await weekly("محاضرة الأحد");
    assert.deepEqual([e.seriesId, e.repeat?.freq, e.repeatText, e.isOccurrence], [e.id, "WEEKLY", "كل أسبوع (الأحد)", false]);
    assert.equal(await db.event.count({ where: { title: "محاضرة الأحد" } }), 1);
    assert.deepEqual(await days("محاضرة الأحد"), ["2026-10-11 10:00", "2026-10-18 10:00", "2026-10-25 10:00", "2026-11-01 10:00", "2026-11-08 10:00"]);
    const one = (await svc.listEvents(me, range("2026-10-18", "2026-10-19"))).find((x) => x.title === "محاضرة الأحد")!;
    assert.deepEqual([one.id, one.isOccurrence, one.endAt], [e.id, true, "2026-10-18T08:30:00.000Z"]);
  });
  test("an event that started before the window but is still going shows (overlap), a finished series does not", async () => {
    await svc.createEvent(me, { title: "ليلة طويلة", start: { date: "2026-10-12", time: "22:00" }, durationMinutes: 300, repeat: { freq: "DAILY", interval: 1, count: 2 } });
    assert.equal((await svc.listEvents(me, range("2026-10-13", "2026-10-13T02:00"))).filter((e) => e.title === "ليلة طويلة").length, 1);
    assert.equal((await svc.listEvents(me, range("2026-11-01", "2026-11-30"))).filter((e) => e.title === "ليلة طويلة").length, 0);
  });
  test("an invalid rule is refused", async () => {
    await assert.rejects(svc.createEvent(me, { title: "x", start: { date: "2026-10-11", time: "10:00" }, repeat: { freq: "HOURLY" } }), ValidationError);
  });
});

describe("changing ONE occurrence", () => {
  test("move it: the others stay, the old slot is empty, the moved one shows in its new place", async () => {
    const e = await weekly("نادي الكتاب");
    const moved = await svc.updateEvent(me, e.id, { start: { date: "2026-10-19", time: "18:00" } }, { mode: "this", date: "2026-10-18" });
    assert.deepEqual([moved.start, moved.exception, moved.seriesId], [{ date: "2026-10-19", time: "18:00" }, true, e.id]);
    assert.deepEqual(await days("نادي الكتاب"), ["2026-10-11 10:00", "2026-10-19 18:00", "2026-10-25 10:00", "2026-11-01 10:00", "2026-11-08 10:00"]);
    assert.equal(await db.event.count({ where: { title: "نادي الكتاب", rrule: { not: null } } }), 1, "the series row is untouched");
  });
  test("change it again: the same single row is edited, not a second one", async () => {
    const e = (await svc.searchEvents(me, "نادي الكتاب"))[0];
    await svc.updateEvent(me, e.id, { title: "نادي الكتاب (ضيف)" }, { mode: "this", date: "2026-10-18" }).catch((x) => assert.ok(x instanceof NotFoundError)); // 18 is empty now: the occurrence moved to 19
    const again = await svc.updateEvent(me, e.id, { location: "المكتبة" }, { mode: "this", date: "2026-10-25" });
    assert.equal(again.location, "المكتبة");
    assert.equal(await db.event.count({ where: { parentEventId: e.id } }), 2);
  });
  test("cancel it: it disappears, the series goes on, and the cancelled day is not re-created", async () => {
    const e = await weekly("جيم");
    await svc.deleteEvent(me, e.id, { mode: "this", date: "2026-10-18" });
    assert.deepEqual(await days("جيم"), ["2026-10-11 10:00", "2026-10-25 10:00", "2026-11-01 10:00", "2026-11-08 10:00"]);
    assert.ok(await svc.getEvent(me, e.id), "the series is still there");
  });
});

describe("changing the whole series, or from one day on", () => {
  test("all: a new time of day applies to every occurrence; a new DAY is refused (that is «this one only»)", async () => {
    const e = await weekly("دوام الأحد");
    await svc.updateEvent(me, e.id, { start: { date: "2026-10-18", time: "11:30" } }, { mode: "all", date: "2026-10-18" });
    assert.deepEqual(await days("دوام الأحد"), ["2026-10-11 11:30", "2026-10-18 11:30", "2026-10-25 11:30", "2026-11-01 11:30", "2026-11-08 11:30"]);
    await assert.rejects(svc.updateEvent(me, e.id, { start: { date: "2026-10-20", time: "11:30" } }, { mode: "all", date: "2026-10-18" }), ValidationError);
  });
  test("following: the old series ends the day before, a new one starts with the change; earlier ones are untouched", async () => {
    const e = await weekly("جلسة أسبوعية");
    const head = await svc.updateEvent(me, e.id, { start: { date: "2026-10-25", time: "16:00" }, location: "المكتب" }, { mode: "following", date: "2026-10-25" });
    assert.notEqual(head.id, e.id);
    assert.deepEqual(await days("جلسة أسبوعية"), ["2026-10-11 10:00", "2026-10-18 10:00", "2026-10-25 16:00", "2026-11-01 16:00", "2026-11-08 16:00"]);
    assert.equal((await svc.getEvent(me, e.id)).repeat?.until, "2026-10-24");
    assert.equal(head.location, "المكتب");
  });
  test("following with a COUNT keeps the total: 6 meetings, change from the 4th = 3 old + 3 new", async () => {
    const e = await weekly("ست لقاءات", { repeat: { freq: "WEEKLY", interval: 1, count: 6 } });
    await svc.updateEvent(me, e.id, { title: "ست لقاءات (جديد)" }, { mode: "following", date: "2026-11-01" });
    const all = await svc.listEvents(me, range("2026-10-01", "2027-03-01"));
    assert.equal(all.filter((x) => x.title === "ست لقاءات").length, 3);
    assert.equal(all.filter((x) => x.title === "ست لقاءات (جديد)").length, 3);
  });
  test("delete from a day on, and delete the whole series (its single changes go with it)", async () => {
    const e = await weekly("درس");
    await svc.updateEvent(me, e.id, { start: { date: "2026-10-19", time: "09:00" } }, { mode: "this", date: "2026-10-18" });
    await svc.deleteEvent(me, e.id, { mode: "following", date: "2026-10-25" });
    assert.deepEqual(await days("درس"), ["2026-10-11 10:00", "2026-10-19 09:00"]);
    await svc.deleteEvent(me, e.id);
    assert.deepEqual(await days("درس"), []);
    assert.equal(await db.event.count({ where: { title: "درس", deletedAt: null } }), 0);
  });
});

describe("reminders for a repeating event", () => {
  test("only the NEXT occurrence is planned, with the time of that occurrence; moving one re-plans around it", async () => {
    const e = await weekly("مراجعة");
    const fu = await db.followUp.findMany({ where: { eventId: e.id, status: "PENDING" } });
    assert.ok(fu.length >= 1);
    assert.ok(fu.every((f) => (f.payload as { occurrence: string }).occurrence === "2026-10-11T07:00:00.000Z"), "all about Sunday 11 Oct 10:00");
    // the next one is cancelled on its own → the series plans the following Sunday
    await svc.deleteEvent(me, e.id, { mode: "this", date: "2026-10-11" });
    const after = await db.followUp.findMany({ where: { eventId: e.id, status: "PENDING" } });
    assert.ok(after.length >= 1 && after.every((f) => (f.payload as { occurrence: string }).occurrence === "2026-10-18T07:00:00.000Z"));
  });
  test("the scheduler plans the next one after an occurrence has passed", async () => {
    const e = await weekly("متابعة أسبوعية");
    const later = new Date("2026-10-11T12:00:00Z"); // after the first occurrence
    await db.$transaction(async (tx) => {
      const row = await tx.event.findUniqueOrThrow({ where: { id: e.id } });
      await planner.syncEventFollowUps(tx, row, later);
    });
    const next = await db.followUp.findMany({ where: { eventId: e.id, status: "PENDING", scheduledAt: { gt: later } } });
    assert.ok(next.some((f) => (f.payload as { occurrence: string }).occurrence === "2026-10-18T07:00:00.000Z"));
    assert.ok((await planner.rollSeriesFollowUps(new Date(Date.now() + 3600_000))) >= 1);
  });
  test("this event's own reminder times replace the defaults; an empty list means none", async () => {
    const a = await svc.createEvent(me, { title: "تذكير مخصص", start: { date: "2026-10-20", time: "15:00" }, reminderOffsets: [45] });
    const planned = await db.followUp.findMany({ where: { eventId: a.id, kind: { in: ["PRE_EVENT", "REMINDER"] }, status: "PENDING" } });
    assert.deepEqual(planned.map((f) => f.scheduledAt.toISOString()), ["2026-10-20T11:15:00.000Z"]);
    const b = await svc.createEvent(me, { title: "بدون تذكير", start: { date: "2026-10-20", time: "15:00" }, reminderOffsets: [] });
    assert.equal(await db.followUp.count({ where: { eventId: b.id, kind: { in: ["PRE_EVENT", "REMINDER"] } } }), 0);
    const c = await svc.updateEvent(me, b.id, { reminderOffsets: null });
    assert.equal(c.reminderOffsets, null);
    assert.ok((await db.followUp.count({ where: { eventId: b.id, kind: { in: ["PRE_EVENT", "REMINDER"] } } })) >= 1, "back to the default reminders");
  });
});

describe("conflicts and search", () => {
  test("a clash is found inside a series too, and the event being moved never clashes with itself", async () => {
    const e = await weekly("تمرين");
    const start = DateTime.fromISO("2026-10-25T10:30", { zone: TZ }).toJSDate();
    const clash = await svc.findConflicts(me, start, new Date(start.getTime() + 3600_000));
    assert.ok(clash.some((c) => c.title === "تمرين"));
    assert.equal((await svc.findConflicts(me, start, new Date(start.getTime() + 3600_000), { ignoreId: e.id })).filter((c) => c.title === "تمرين").length, 0);
    assert.equal((await svc.findConflicts(me, DateTime.fromISO("2026-10-25T13:00", { zone: TZ }).toJSDate(), DateTime.fromISO("2026-10-25T14:00", { zone: TZ }).toJSDate())).filter((c) => c.title === "تمرين").length, 0);
  });
  test("searching a repeating event shows its next occurrence; a duplicate check sees occurrences", async () => {
    const hit = (await svc.searchEvents(me, "تمرين"))[0];
    assert.deepEqual([hit.start.date, hit.isOccurrence], ["2026-10-11", true]);
    assert.ok(await svc.findPossibleDuplicate(me, "تمرين", DateTime.fromISO("2026-10-18T10:00", { zone: TZ }).toJSDate()));
  });
  test("other people never see the series", async () => {
    const o = await db.user.create({ data: { name: "O", email: "series-o@e.com" } });
    const other = { userId: o.id, timezone: TZ, actor: "USER" as const, now: NOW };
    assert.equal((await svc.listEvents(other, range("2026-10-01", "2026-12-01"))).length, 0);
  });
});

describe("making an existing event repeat (or stop repeating)", () => {
  test("a one-off event becomes a weekly series on the same row; removing the rule leaves the first one only", async () => {
    const one = await svc.createEvent(me, { title: "تقوية", start: { date: "2026-10-14", time: "16:00" } });
    assert.equal(await db.event.count({ where: { title: "تقوية" } }), 1);
    const up = await svc.updateEvent(me, one.id, { repeat: { freq: "WEEKLY", interval: 1, count: 3 } });
    assert.equal(up.repeatText, "كل أسبوع (الأربعاء) · 3 مرات");
    assert.deepEqual(await days("تقوية"), ["2026-10-14 16:00", "2026-10-21 16:00", "2026-10-28 16:00"]);
    assert.equal(await db.event.count({ where: { title: "تقوية" } }), 1, "no copies were made");
    await svc.updateEvent(me, one.id, { repeat: null });
    assert.deepEqual(await days("تقوية"), ["2026-10-14 16:00"]);
  });
});
