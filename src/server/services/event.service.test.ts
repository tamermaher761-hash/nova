import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";
import { NotFoundError, ValidationError } from "@/server/errors";
import type { ServiceContext as Ctx } from "./context";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let svc: typeof import("./event.service");

const NOW = new Date("2026-10-08T09:00:00Z"); // Thu 12:00 Amman
let me: Ctx;
let other: Ctx;

before(async () => {
  ({ db } = await import("@/server/db/client"));
  svc = await import("./event.service");
  const a = await db.user.create({ data: { name: "Me", email: "me@e.com" } });
  const b = await db.user.create({ data: { name: "Other", email: "o@e.com" } });
  me = { userId: a.id, timezone: "Asia/Amman", actor: "AI", now: NOW };
  other = { userId: b.id, timezone: "Asia/Amman", actor: "USER", now: NOW };
});

describe("createEvent", () => {
  test("doctor Sunday 14:00 Amman → 11:00Z, default 60 min", async () => {
    const e = await svc.createEvent(me, { title: "موعد عند الدكتور", start: { date: "2026-10-11", time: "14:00" } });
    assert.equal(e.startAt, "2026-10-11T11:00:00.000Z");
    assert.equal(e.endAt, "2026-10-11T12:00:00.000Z");
    assert.deepEqual(e.start, { date: "2026-10-11", time: "14:00" });
    assert.equal(e.allDay, false);
    const row = await db.event.findUniqueOrThrow({ where: { id: e.id } });
    assert.equal(row.source, "AI_CHAT");
    assert.equal(row.timezone, "Asia/Amman");
  });

  test("all-day event spans the local day", async () => {
    const e = await svc.createEvent(me, { title: "رحلة", start: { date: "2026-10-15", time: null }, end: { date: "2026-10-16", time: null } });
    assert.equal(e.allDay, true);
    assert.equal(e.startAt, "2026-10-14T21:00:00.000Z");
    assert.equal(e.endAt, "2026-10-16T21:00:00.000Z");
    assert.deepEqual(e.end, { date: "2026-10-16", time: null });
  });

  test("end before start is rejected", async () => {
    await assert.rejects(
      svc.createEvent(me, { title: "x", start: { date: "2026-10-11", time: "14:00" }, end: { date: "2026-10-11", time: "13:00" } }),
      ValidationError,
    );
  });
});

describe("updateEvent", () => {
  test("moving start keeps duration, bumps scheduleVersion, logs from→to", async () => {
    const e = await svc.createEvent(me, { title: "اجتماع", start: { date: "2026-10-12", time: "14:00" }, durationMinutes: 90 });
    const u = await svc.updateEvent(me, e.id, { start: { date: "2026-10-12", time: "16:00" } });
    assert.deepEqual(u.start, { date: "2026-10-12", time: "16:00" });
    assert.equal(u.endAt, "2026-10-12T14:30:00.000Z"); // 17:30 local
    const row = await db.event.findUniqueOrThrow({ where: { id: e.id } });
    assert.equal(row.scheduleVersion, 2);
    const log = await db.activity.findFirst({ where: { entityId: e.id, action: "event.rescheduled" } });
    assert.ok(log?.summary.includes("→"));
  });

  test("title-only change doesn't bump version", async () => {
    const e = await svc.createEvent(me, { title: "a", start: { date: "2026-10-13", time: "09:00" } });
    await svc.updateEvent(me, e.id, { title: "b" });
    assert.equal((await db.event.findUniqueOrThrow({ where: { id: e.id } })).scheduleVersion, 1);
  });
});

describe("queries", () => {
  test("listEvents overlap + upcoming + search + duplicates", async () => {
    const ctx: Ctx = { ...me, userId: (await db.user.create({ data: { name: "Q", email: "q@e.com" } })).id };
    await svc.createEvent(ctx, { title: "محاضرة", start: { date: "2026-10-09", time: "10:00" } });
    await svc.createEvent(ctx, { title: "موعد الدكتور", start: { date: "2026-10-11", time: "14:00" }, location: "عيادة" });
    await svc.createEvent(ctx, { title: "قديم", start: { date: "2026-10-01", time: "10:00" } });

    assert.deepEqual((await svc.upcomingEvents(ctx, 7)).map((e) => e.title), ["محاضرة", "موعد الدكتور"]);
    assert.deepEqual((await svc.searchEvents(ctx, "الدكتور")).map((e) => e.title), ["موعد الدكتور"]);
    assert.deepEqual((await svc.searchEvents(ctx, "عيادة")).map((e) => e.title), ["موعد الدكتور"]);
    const dup = await svc.findPossibleDuplicate(ctx, "موعد الدكتور", new Date("2026-10-11T12:00:00Z"));
    assert.equal(dup?.title, "موعد الدكتور");
    assert.equal(await svc.findPossibleDuplicate(ctx, "شي تاني", new Date("2026-10-11T12:00:00Z")), null);
  });
});

describe("isolation", () => {
  test("other user can't see or change my event", async () => {
    const e = await svc.createEvent(me, { title: "خاص", start: { date: "2026-10-20", time: "10:00" } });
    await assert.rejects(svc.getEvent(other, e.id), NotFoundError);
    await assert.rejects(svc.updateEvent(other, e.id, { title: "x" }), NotFoundError);
    await assert.rejects(svc.deleteEvent(other, e.id), NotFoundError);
    assert.equal((await svc.searchEvents(other, "خاص")).length, 0);
  });
});
