import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";
import type { ServiceContext as Ctx } from "@/server/services/context";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let events: typeof import("@/server/services/event.service");
let tasks: typeof import("@/server/services/task.service");
let reminders: typeof import("@/server/services/reminder.service");
let dispatch: typeof import("./dispatcher");

// Wednesday 2026-10-07 18:00 Amman (UTC+3)
const WED_18 = new Date("2026-10-07T15:00:00Z");
const at = (iso: string) => new Date(iso);

before(async () => {
  ({ db } = await import("@/server/db/client"));
  events = await import("@/server/services/event.service");
  tasks = await import("@/server/services/task.service");
  reminders = await import("@/server/services/reminder.service");
  dispatch = await import("./dispatcher");
});

let n = 0;
async function user(prefs: Record<string, unknown> = {}): Promise<Ctx> {
  const u = await db.user.create({ data: { name: "U", email: `u${n++}@f.com`, preference: { create: { timezone: "Asia/Amman", ...prefs } } } });
  return { userId: u.id, timezone: "Asia/Amman", actor: "AI", now: WED_18 };
}
const plan = (userId: string) =>
  db.followUp.findMany({ where: { userId, status: { notIn: ["CANCELLED", "RESOLVED"] } }, orderBy: { scheduledAt: "asc" } });

describe("planner", () => {
  test("doctor Sun 14:00 → confirm Thu 14:00, remind Sat 14:00, pre-event Sun 12:00", async () => {
    const ctx = await user();
    await events.createEvent(ctx, { title: "موعد الدكتور", start: { date: "2026-10-11", time: "14:00" } });
    const p = await plan(ctx.userId);
    assert.deepEqual(
      p.map((f) => [f.kind, f.scheduledAt.toISOString()]),
      [
        ["CONFIRMATION", "2026-10-08T11:00:00.000Z"],
        ["REMINDER", "2026-10-10T11:00:00.000Z"],
        ["PRE_EVENT", "2026-10-11T09:00:00.000Z"],
      ],
    );
    assert.equal(p[0].expectsResponse, true);
  });

  test("reschedule cancels the old plan and builds a new one", async () => {
    const ctx = await user();
    const e = await events.createEvent(ctx, { title: "موعد", start: { date: "2026-10-11", time: "14:00" } });
    await events.updateEvent(ctx, e.id, { start: { date: "2026-10-11", time: "16:00" } });
    const p = await plan(ctx.userId);
    assert.equal(p.length, 3);
    assert.ok(p.every((f) => f.sourceVersion === 2));
    assert.equal(p[2].scheduledAt.toISOString(), "2026-10-11T11:00:00.000Z"); // 14:00 local = 2h before 16:00
    assert.equal(await db.followUp.count({ where: { userId: ctx.userId, status: "CANCELLED" } }), 3);
  });

  test("quiet hours: 2h-before for a 07:00 event would be 05:00 → skipped, not sent at night", async () => {
    const ctx = await user();
    await events.createEvent(ctx, { title: "رحلة", start: { date: "2026-10-12", time: "07:00" } });
    const kinds = (await plan(ctx.userId)).map((f) => f.kind);
    assert.ok(!kinds.includes("PRE_EVENT"));
    assert.ok(kinds.includes("REMINDER"));
  });

  test("event tomorrow gets no 'still on?' question", async () => {
    const ctx = await user();
    await events.createEvent(ctx, { title: "محاضرة", start: { date: "2026-10-08", time: "10:00" } });
    assert.ok(!(await plan(ctx.userId)).some((f) => f.kind === "CONFIRMATION"));
  });

  test("deleting the event cancels everything", async () => {
    const ctx = await user();
    const e = await events.createEvent(ctx, { title: "x", start: { date: "2026-10-11", time: "14:00" } });
    await events.deleteEvent(ctx, e.id);
    assert.equal((await plan(ctx.userId)).length, 0);
  });

  test("confirming the event resolves the pending question", async () => {
    const ctx = await user();
    const e = await events.createEvent(ctx, { title: "x", start: { date: "2026-10-11", time: "14:00" } });
    await events.updateEvent(ctx, e.id, { status: "CONFIRMED" });
    const kinds = (await plan(ctx.userId)).map((f) => f.kind);
    assert.deepEqual(kinds, ["REMINDER", "PRE_EVENT"]);
  });

  test("task due tomorrow → nudge at 09:00; completing it cancels the nudge", async () => {
    const ctx = await user();
    const t = await tasks.createTask(ctx, { title: "اشتري هدية", due: { date: "2026-10-08", time: null } });
    const [fu] = await plan(ctx.userId);
    assert.equal(fu.kind, "TASK_DUE");
    assert.equal(fu.scheduledAt.toISOString(), "2026-10-08T06:00:00.000Z");
    await tasks.setTaskCompleted(ctx, t.id, true);
    assert.equal((await plan(ctx.userId)).length, 0);
  });
});

describe("dispatcher", () => {
  test("Thursday 14:00: the 'still on?' question lands in chat + one notification", async () => {
    const ctx = await user();
    await events.createEvent(ctx, { title: "موعد الدكتور", start: { date: "2026-10-11", time: "14:00" } });
    const stats = await dispatch.processDueFollowUps(at("2026-10-08T11:00:30Z"), "test", ctx.userId);
    assert.equal(stats.sent, 1);
    const msg = await db.message.findFirstOrThrow({ where: { userId: ctx.userId, role: "SYSTEM" } });
    assert.match(msg.content, /موعد الدكتور/);
    assert.match(msg.content, /قائم/);
    const fu = await db.followUp.findUniqueOrThrow({ where: { id: msg.followUpId! } });
    assert.equal(fu.status, "SENT");
    assert.equal(await db.notification.count({ where: { userId: ctx.userId } }), 1);
    // nothing is sent twice
    assert.equal((await dispatch.processDueFollowUps(at("2026-10-08T11:01:30Z"), "test", ctx.userId)).sent, 0);
  });

  test("no answer → asked once more later → then expires (no spam)", async () => {
    const ctx = await user();
    await events.createEvent(ctx, { title: "موعد", start: { date: "2026-10-11", time: "14:00" } });
    await dispatch.processDueFollowUps(at("2026-10-08T11:00:30Z"), "test", ctx.userId); // Thu 14:00 sent
    const s1 = await dispatch.processDueFollowUps(at("2026-10-09T00:00:00Z"), "test", ctx.userId); // deadline +12h passed → retry scheduled
    assert.equal(s1.retried, 1);
    await dispatch.processDueFollowUps(at("2026-10-09T06:30:00Z"), "test", ctx.userId); // Fri 09:30 local → 2nd ask
    const asks = await db.message.findMany({ where: { userId: ctx.userId, role: "SYSTEM" }, orderBy: { createdAt: "asc" } });
    assert.equal(asks.length, 2);
    assert.match(asks[1].content, /لسا ما أكدتلي/);
    const s2 = await dispatch.processDueFollowUps(at("2026-10-09T19:00:00Z"), "test", ctx.userId);
    assert.equal(s2.expired, 1);
  });

  test("user answers → resolved, not asked again", async () => {
    const ctx = await user();
    await events.createEvent(ctx, { title: "موعد", start: { date: "2026-10-11", time: "14:00" } });
    await dispatch.processDueFollowUps(at("2026-10-08T11:00:30Z"), "test", ctx.userId);
    const [waiting] = await dispatch.awaitingFollowUps(ctx.userId);
    await dispatch.resolveFollowUp(ctx.userId, waiting.id, "confirmed");
    assert.equal((await db.followUp.findUniqueOrThrow({ where: { id: waiting.id } })).status, "RESOLVED");
    const s = await dispatch.processDueFollowUps(at("2026-10-09T00:00:00Z"), "test", ctx.userId);
    assert.equal(s.retried, 0);
  });

  test("quiet hours postpone a due non-critical message to the morning", async () => {
    const ctx = await user();
    await tasks.createTask(ctx, { title: "ادرس", due: { date: "2026-10-09", time: null } });
    const fu = (await plan(ctx.userId))[0];
    await db.followUp.update({ where: { id: fu.id }, data: { scheduledAt: at("2026-10-08T21:00:00Z") } }); // forced to 00:00 local
    const s = await dispatch.processDueFollowUps(at("2026-10-08T21:00:30Z"), "test", ctx.userId);
    assert.equal(s.postponed, 1);
    assert.equal((await db.followUp.findUniqueOrThrow({ where: { id: fu.id } })).scheduledAt.toISOString(), "2026-10-09T05:00:00.000Z");
  });

  test("daily budget: over the limit → postponed; same-tick items coalesce into ONE notification", async () => {
    const ctx = await user({ maxProactivePerDay: 1 });
    await tasks.createTask(ctx, { title: "أ", due: { date: "2026-10-08", time: null } });
    await tasks.createTask(ctx, { title: "ب", due: { date: "2026-10-08", time: null } });
    const s1 = await dispatch.processDueFollowUps(at("2026-10-08T06:00:30Z"), "test", ctx.userId);
    assert.equal(s1.sent, 2);
    assert.equal(await db.notification.count({ where: { userId: ctx.userId } }), 1);
    await tasks.createTask(ctx, { title: "ج", due: { date: "2026-10-08", time: "20:00" } }); // nudge 19:00
    const s2 = await dispatch.processDueFollowUps(at("2026-10-08T16:00:30Z"), "test", ctx.userId);
    assert.equal(s2.sent, 0);
    assert.equal(s2.expired + s2.postponed, 1);
  });

  test("explicit reminder fires at the exact time, even in quiet hours", async () => {
    const ctx = await user();
    await reminders.createReminder(ctx, { message: "اتصل بخالي", at: { date: "2026-10-14", time: "23:30" } });
    const s = await dispatch.processDueFollowUps(at("2026-10-14T20:30:10Z"), "test", ctx.userId);
    assert.equal(s.sent, 1);
    const msg = await db.message.findFirstOrThrow({ where: { userId: ctx.userId, role: "SYSTEM" } });
    assert.match(msg.content, /اتصل بخالي/);
    assert.equal((await db.reminder.findFirstOrThrow({ where: { userId: ctx.userId } })).status, "FIRED");
  });

  test("a stale follow-up (event changed meanwhile) is cancelled, not sent", async () => {
    const ctx = await user();
    const e = await events.createEvent(ctx, { title: "x", start: { date: "2026-10-11", time: "14:00" } });
    const fu = (await plan(ctx.userId))[0];
    await db.event.update({ where: { id: e.id }, data: { scheduleVersion: 9 } }); // simulate race
    await dispatch.processDueFollowUps(at("2026-10-08T11:00:30Z"), "test", ctx.userId);
    assert.equal((await db.followUp.findUniqueOrThrow({ where: { id: fu.id } })).status, "CANCELLED");
  });
});

describe("never interrupts a conversation", () => {
  test("a 'still on?' question waits while the user is chatting, and goes out once they've been quiet", async () => {
    const ctx = await user();
    await events.createEvent(ctx, { title: "امتحان", start: { date: "2026-10-11", time: "14:00" } });
    const due = new Date("2026-10-08T11:00:30Z"); // Thu 14:00 — the CONFIRMATION is due
    const talking = new Date(due.getTime() - 3 * 60_000); // user wrote 3 minutes ago
    const conv = await (await import("@/server/services/conversation.service")).getMainConversation(ctx.userId);
    await db.message.create({ data: { userId: ctx.userId, conversationId: conv.id, role: "USER", content: "كيفك", parts: [{ type: "text", text: "كيفك" }], createdAt: talking } });

    const s1 = await dispatch.processDueFollowUps(due, "t", ctx.userId);
    assert.equal(s1.sent, 0);
    assert.equal(s1.postponed >= 1, true);
    assert.equal(await db.message.count({ where: { userId: ctx.userId, role: "SYSTEM" } }), 0, "nothing was posted into the chat");

    const later = new Date(due.getTime() + 31 * 60_000); // 34 minutes after their last message
    const s2 = await dispatch.processDueFollowUps(later, "t", ctx.userId);
    assert.equal(s2.sent, 1);
    assert.match((await db.message.findFirstOrThrow({ where: { userId: ctx.userId, role: "SYSTEM" } })).content, /امتحان/);
  });
});
