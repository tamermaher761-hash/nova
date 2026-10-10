import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";
import type { ServiceContext as Ctx } from "@/server/services/context";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let planner: typeof import("./planner");
let events: typeof import("@/server/services/event.service");
let tasks: typeof import("@/server/services/task.service");
let dispatch: typeof import("@/server/followups/dispatcher");

before(async () => {
  ({ db } = await import("@/server/db/client"));
  planner = await import("./planner");
  events = await import("@/server/services/event.service");
  tasks = await import("@/server/services/task.service");
  dispatch = await import("@/server/followups/dispatcher");
});

let n = 0;
async function user(now: string): Promise<Ctx> {
  const u = await db.user.create({ data: { name: "Maher", email: `p${n++}@pl.com`, preference: { create: { timezone: "Asia/Amman" } } } });
  return { userId: u.id, timezone: "Asia/Amman", actor: "USER", now: new Date(now) };
}

describe("findFreeSlots", () => {
  test("gaps between events inside working hours (09:00–21:00), with 10-min buffers", async () => {
    const ctx = await user("2026-10-07T15:00:00Z"); // Wed 18:00
    await events.createEvent(ctx, { title: "محاضرة", start: { date: "2026-10-08", time: "10:00" }, durationMinutes: 120 });
    await events.createEvent(ctx, { title: "شغل", start: { date: "2026-10-08", time: "15:00" }, durationMinutes: 180 });
    const { slots } = await planner.findFreeSlots(ctx, "2026-10-08", 60);
    assert.deepEqual(slots.map((s) => `${s.start}-${s.end}`), ["12:10-14:50", "18:10-21:00"]);
  });

  test("today starts from now", async () => {
    const ctx = await user("2026-10-07T15:02:00Z"); // 18:02
    const { slots } = await planner.findFreeSlots(ctx, "2026-10-07", 30);
    assert.deepEqual(slots.map((s) => s.start), ["18:05"]);
  });
});

describe("whatNow", () => {
  test("50 free minutes before the next event → picks the urgent task that fits", async () => {
    const ctx = await user("2026-10-08T10:00:00Z"); // Thu 13:00
    await events.createEvent(ctx, { title: "موعد", start: { date: "2026-10-08", time: "14:00" } });
    await tasks.createTask(ctx, { title: "مشروع كبير", priority: "HIGH", estimatedMinutes: 180, due: { date: "2026-10-12", time: null } });
    await tasks.createTask(ctx, { title: "الفصل 3", priority: "HIGH", estimatedMinutes: 35, due: { date: "2026-10-08", time: null } });
    await tasks.createTask(ctx, { title: "رتّب الغرفة", priority: "LOW", estimatedMinutes: 20 });
    const r = await planner.whatNow(ctx);
    assert.equal(r.availableMinutes, 50);
    assert.equal(r.nextEvent?.title, "موعد");
    assert.equal(r.suggestions[0].task.title, "الفصل 3");
    assert.equal(r.suggestions[0].fits, true);
    assert.ok(r.suggestions[0].reasons.includes("مستحقة اليوم"));
  });

  test("overdue beats everything", async () => {
    const ctx = await user("2026-10-08T10:00:00Z");
    await tasks.createTask(ctx, { title: "عادي", priority: "URGENT" });
    await tasks.createTask(ctx, { title: "متأخر", priority: "LOW", due: { date: "2026-10-06", time: null } });
    assert.equal((await planner.whatNow(ctx)).suggestions[0].task.title, "متأخر");
  });
});

describe("daily briefing", () => {
  test("built from real data and delivered at 08:00 local", async () => {
    const ctx = await user("2026-10-07T15:00:00Z"); // Wed 18:00
    await events.createEvent(ctx, { title: "امتحان فيزيا", start: { date: "2026-10-08", time: "10:00" } });
    await tasks.createTask(ctx, { title: "راجع الفصل 4", priority: "HIGH", due: { date: "2026-10-08", time: null } });
    await dispatch.processDueFollowUps(new Date("2026-10-07T15:00:00Z"), "t", ctx.userId); // plans tomorrow's briefing
    const fu = await db.followUp.findFirstOrThrow({ where: { userId: ctx.userId, kind: "DAILY_BRIEFING" } });
    assert.equal(fu.scheduledAt.toISOString(), "2026-10-08T05:00:00.000Z");

    await dispatch.processDueFollowUps(new Date("2026-10-08T05:00:30Z"), "t", ctx.userId);
    const msg = await db.message.findFirstOrThrow({ where: { userId: ctx.userId, followUpId: fu.id } });
    assert.match(msg.content, /صباح الخير Maher/);
    assert.match(msg.content, /📅 1 موعد/);
    assert.match(msg.content, /امتحان فيزيا الساعة 10:00/);
    assert.match(msg.content, /1\. راجع الفصل 4/);
  });

  test("empty day → no briefing notification", async () => {
    const ctx = await user("2026-10-07T15:00:00Z");
    await dispatch.processDueFollowUps(new Date("2026-10-07T15:00:00Z"), "t", ctx.userId);
    await dispatch.processDueFollowUps(new Date("2026-10-08T05:00:30Z"), "t", ctx.userId);
    assert.equal(await db.notification.count({ where: { userId: ctx.userId } }), 0);
    const fu = await db.followUp.findFirstOrThrow({ where: { userId: ctx.userId, kind: "DAILY_BRIEFING" } });
    assert.equal(fu.outcome, "nothing_to_report");
  });
});
