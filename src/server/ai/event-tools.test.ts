import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let buildTools: typeof import("./tools").buildTools;
let decidePendingAction: typeof import("./actions").decidePendingAction;
let events: typeof import("@/server/services/event.service");
let ctx: import("@/server/services/context").ServiceContext;
let conversationId: string;
const NOW = new Date("2026-10-08T09:00:00Z"); // Thu 12:00 Amman
const TZ = "Asia/Amman";

before(async () => {
  ({ db } = await import("@/server/db/client"));
  ({ buildTools } = await import("./tools"));
  ({ decidePendingAction } = await import("./actions"));
  events = await import("@/server/services/event.service");
  const u = await db.user.create({ data: { name: "Maher", email: "evtools@t.com" } });
  await db.userPreference.create({ data: { userId: u.id, timezone: TZ } });
  conversationId = (await db.conversation.create({ data: { userId: u.id } })).id;
  ctx = { userId: u.id, timezone: TZ, actor: "AI", now: NOW };
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = async (name: string, input: Record<string, unknown>): Promise<any> => {
  const tools = buildTools(ctx, { conversationId, confirmationMode: "SMART" }) as unknown as Record<string, { execute: (i: unknown, o: unknown) => Promise<unknown> }>;
  return tools[name].execute(input, { toolCallId: "x", messages: [], context: {} });
};
const days = async (title: string) =>
  (await events.listEvents(ctx, { from: DateTime.fromISO("2026-10-08", { zone: TZ }).toJSDate(), to: DateTime.fromISO("2026-11-12", { zone: TZ }).toJSDate() })).filter((e) => e.title === title).map((e) => `${e.start.date} ${e.start.time}`);

describe("create_event with a repeat", () => {
  test("«كل أحد وخميس» is ONE event with a rule, not copies", async () => {
    const r = await run("create_event", { title: "كورس لغة", date: "2026-10-11", time: "17:00", duration_minutes: 60, repeat: { freq: "WEEKLY", days: ["SU", "TH"], count: 6 } });
    assert.equal(r.status, "done");
    assert.equal(await db.event.count({ where: { userId: ctx.userId, title: "كورس لغة" } }), 1);
    assert.deepEqual(await days("كورس لغة"), ["2026-10-11 17:00", "2026-10-15 17:00", "2026-10-18 17:00", "2026-10-22 17:00", "2026-10-25 17:00", "2026-10-29 17:00"]);
  });
  test("a clash proposes free gaps the same day", async () => {
    await run("create_event", { title: "اجتماع ثابت", date: "2026-10-14", time: "10:00", duration_minutes: 60 });
    const r = await run("create_event", { title: "موعد يتعارض", date: "2026-10-14", time: "10:30", duration_minutes: 60 });
    assert.equal(r.conflicts?.length, 1);
    assert.ok(r.alternatives.length >= 1 && r.alternatives.every((a: string) => a.startsWith("2026-10-14")), JSON.stringify(r.alternatives));
  });
  test("a repeating event that clashes is noticed from its first day", async () => {
    const r = await run("create_event", { title: "تكرار يتعارض", date: "2026-10-14", time: "10:15", duration_minutes: 30, repeat: { freq: "WEEKLY" } });
    assert.ok(r.conflicts?.some((c: { title: string }) => c.title === "اجتماع ثابت"));
  });
});

describe("create_events: a pasted schedule", () => {
  test("every row lands as written; past rows, rows already there and exact repeats are skipped and reported", async () => {
    const row = (title: string, date: string, time: string, end_time?: string) => ({ title, date, time, end_time, description: "عمل" });
    const r = await run("create_events", {
      items: [
        row("اجتماع فريق التطوير", "2026-10-14", "08:15", "09:00"),
        row("مراجعة المشروع", "2026-10-14", "10:30", "12:00"),
        row("غداء مع أحمد", "2026-10-15", "13:15", "14:00"),
        row("غداء مع أحمد", "2026-10-15", "13:15", "14:00"),
        row("كرة قدم", "2026-10-16", "18:00", "19:30"),
        row("قديم", "2026-10-01", "09:00"),
        row("اجتماع ثابت", "2026-10-14", "10:00"),
      ],
    });
    assert.equal(r.status, "done");
    assert.equal(r.added, 4);
    assert.deepEqual(r.skipped.map((s: { title: string; why: string }) => [s.title, s.why]), [["قديم", "in_the_past"], ["اجتماع ثابت", "already_there"]]);
    assert.deepEqual(await days("غداء مع أحمد"), ["2026-10-15 13:15"]);
    const dev = (await events.listEvents(ctx, { from: DateTime.fromISO("2026-10-14", { zone: TZ }).toJSDate(), to: DateTime.fromISO("2026-10-15", { zone: TZ }).toJSDate() })).find((e) => e.title === "اجتماع فريق التطوير");
    assert.equal(dev?.end?.time, "09:00");
  });
  test("nothing new to add says so", async () => {
    const r = await run("create_events", { items: [{ title: "كرة قدم", date: "2026-10-16", time: "18:00" }] });
    assert.equal(r.status, "nothing_added");
  });
});

describe("changing a repeating event through the tools", () => {
  test("no scope → the tool asks for it (and the answer has the event, not a change)", async () => {
    const series = (await events.searchEvents(ctx, "كورس لغة"))[0];
    const r = await run("update_event", { event_id: series.id, time: "18:00" });
    assert.equal(r.status, "needs_scope");
    assert.equal(r.event.repeats, "كل أسبوع (الخميس والأحد) · 6 مرات");
    const d = await run("delete_event", { event_id: series.id });
    assert.equal(d.status, "needs_scope");
    assert.equal(await db.pendingAction.count({ where: { userId: ctx.userId } }), 0, "nothing was parked for confirmation");
  });
  test("a scope without a day is refused with a hint", async () => {
    const series = (await events.searchEvents(ctx, "كورس لغة"))[0];
    const r = await run("update_event", { event_id: series.id, scope: "this", time: "18:00" });
    assert.equal(r.error, "occurrence_date_required");
  });
  test("«this one only» moves one day; the rest are untouched", async () => {
    const series = (await events.searchEvents(ctx, "كورس لغة"))[0];
    const r = await run("update_event", { event_id: series.id, scope: "this", occurrence_date: "2026-10-18", time: "19:00" });
    assert.equal(r.status, "done");
    assert.deepEqual(await days("كورس لغة"), ["2026-10-11 17:00", "2026-10-15 17:00", "2026-10-18 19:00", "2026-10-22 17:00", "2026-10-25 17:00", "2026-10-29 17:00"]);
  });
  test("«all of them» changes the time of day everywhere (single changes keep their own)", async () => {
    const series = (await events.searchEvents(ctx, "كورس لغة"))[0];
    const r = await run("update_event", { event_id: series.id, scope: "all", time: "16:00" });
    assert.equal(r.status, "done");
    assert.deepEqual(await days("كورس لغة"), ["2026-10-11 16:00", "2026-10-15 16:00", "2026-10-18 19:00", "2026-10-22 16:00", "2026-10-25 16:00", "2026-10-29 16:00"]);
  });
  test("deleting one day needs the person's button; approving cancels only that day", async () => {
    const series = (await events.searchEvents(ctx, "كورس لغة"))[0];
    const r = await run("delete_event", { event_id: series.id, scope: "this", occurrence_date: "2026-10-22" });
    assert.equal(r.status, "needs_confirmation");
    assert.match(r.summary, /2026-10-22/);
    await decidePendingAction(ctx, r.pending_action_id, true);
    assert.deepEqual(await days("كورس لغة"), ["2026-10-11 16:00", "2026-10-15 16:00", "2026-10-18 19:00", "2026-10-25 16:00", "2026-10-29 16:00"]);
  });
  test("moving a one-off event onto another says so", async () => {
    const e = await run("create_event", { title: "للنقل", date: "2026-10-16", time: "09:00", duration_minutes: 60 });
    assert.equal(e.status, "done");
    const one = (await events.searchEvents(ctx, "للنقل"))[0];
    const r = await run("update_event", { event_id: one.id, date: "2026-10-14", time: "10:00" });
    assert.equal(r.status, "done");
    assert.ok(r.conflicts?.some((c: { title: string }) => c.title === "اجتماع ثابت"));
  });
});

describe("find_free_time", () => {
  test("across several days, around repeating events too, and only the part of the day asked for", async () => {
    const r = await run("find_free_time", { date: "2026-10-18", to_date: "2026-10-19", duration_minutes: 120, part_of_day: "morning" });
    // Sun 18: «كورس لغة» 19:00 (moved) and the series are not in the morning; the 16:00 repeat is after noon
    assert.ok(r.days.length >= 1);
    for (const d of r.days) for (const sl of d.slots) assert.ok(sl.start < "12:00" && sl.end <= "12:00", `${d.date} ${sl.start}-${sl.end}`);
    assert.ok(r.suggestions.length >= 1 && r.suggestions.length <= 3);
    const pm = await run("find_free_time", { date: "2026-10-25", duration_minutes: 60, part_of_day: "afternoon" });
    // the series meets Sun 25 Oct at 16:00 (that day was not changed) → the afternoon gap must not cover it
    assert.ok(pm.days[0].slots.every((sl: { start: string; end: string }) => !(sl.start <= "16:00" && sl.end > "16:00")), JSON.stringify(pm.days[0].slots));
  });
  test("a length that fits nowhere says so", async () => {
    const r = await run("find_free_time", { date: "2026-10-14", duration_minutes: 600 });
    assert.deepEqual(r.days, []);
    assert.match(r.note, /No free gap/);
  });
});
