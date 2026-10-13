import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { MockLanguageModelV4 } from "ai/test";
import { setupTestDatabase } from "@/test/db";
import { NotFoundError } from "@/server/errors";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let svc: typeof import("@/server/services/event.service");
let quick: typeof import("./quick-add");
let smart: typeof import("./smart");
let ctx: import("@/server/services/context").ServiceContext;
const NOW = new Date("2026-10-08T09:00:00Z"); // Thu 12:00 Amman
const TZ = "Asia/Amman";
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };
const said = (json: unknown) => {
  const prompts: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (o) => {
      prompts.push(JSON.stringify(o.prompt));
      return { content: [{ type: "text", text: typeof json === "string" ? json : JSON.stringify(json) }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] };
    },
  });
  return { model, prompts };
};

before(async () => {
  ({ db } = await import("@/server/db/client"));
  svc = await import("@/server/services/event.service");
  quick = await import("./quick-add");
  smart = await import("./smart");
  const u = await db.user.create({ data: { name: "Maher", email: "quick@t.com" } });
  await db.userPreference.create({ data: { userId: u.id, timezone: TZ } });
  ctx = { userId: u.id, timezone: TZ, actor: "USER", now: NOW };
});

describe("one sentence → an event", () => {
  test("a repeating lecture: the model's reading becomes ONE event with a rule; the model sees the real calendar", async () => {
    const { model, prompts } = said({ title: "محاضرة فيزياء", date: "2026-10-11", time: "10:00", end_time: null, duration_minutes: 120, location: "قاعة 3", repeat: { freq: "WEEKLY", interval: 1, days: ["SU", "TH"], count: null, until: "2026-12-31" }, reminders: [30], missing: null });
    const r = await quick.quickAddEvent(ctx, "محاضرة فيزياء كل أحد وخميس الساعة 10 لساعتين قاعة 3 لحد آخر السنة", { model });
    assert.equal(r.status, "created");
    if (r.status !== "created") return;
    assert.deepEqual([r.event.title, r.event.start, r.event.location, r.event.reminderOffsets], ["محاضرة فيزياء", { date: "2026-10-11", time: "10:00" }, "قاعة 3", [30]]);
    assert.equal(r.event.repeat?.until, "2026-12-31");
    assert.equal(await db.event.count({ where: { userId: ctx.userId, title: "محاضرة فيزياء" } }), 1);
    assert.match(prompts[0], /2026-10-11 الأحد/, "the model is given the next days with their weekdays");
    assert.match(prompts[0], /2026-10-09 الجمعة \(بكرا\)/);
  });
  test("a clash comes back with what it clashes with and free gaps to move to", async () => {
    const { model } = said({ title: "اجتماع", date: "2026-10-11", time: "10:30", duration_minutes: 60, missing: null });
    const r = await quick.quickAddEvent(ctx, "اجتماع الأحد 10:30", { model });
    assert.equal(r.status, "created");
    if (r.status !== "created") return;
    assert.ok(r.conflicts.some((c) => c.title === "محاضرة فيزياء"));
    assert.ok(r.alternatives.length >= 1);
  });
  test("what the sentence does not say is asked back, not guessed", async () => {
    const r1 = await quick.quickAddEvent(ctx, "موعد عند الدكتور", { model: said({ title: "موعد عند الدكتور", date: null, time: null, missing: "أي يوم؟" }).model });
    assert.deepEqual(r1, { status: "needs_info", message: "أي يوم؟" });
    const r2 = await quick.quickAddEvent(ctx, "الأحد 5", { model: said({ title: "", date: "2026-10-11", time: "17:00", missing: null }).model });
    assert.equal(r2.status, "needs_info");
    assert.equal((await quick.quickAddEvent(ctx, "ab", { model: said({}).model })).status, "needs_info");
  });
  test("junk from the model is cleaned or refused: bad times become all-day, a bad repeat is dropped, text that is not JSON is an error", async () => {
    const r = await quick.quickAddEvent(ctx, "عيد ميلاد ماما الجمعة", { model: said({ title: "عيد ميلاد ماما", date: "2026-10-09", time: "25:99", repeat: { freq: "HOURLY" }, reminders: [-5, 99999, 60], missing: null }).model });
    assert.equal(r.status, "created");
    if (r.status === "created") assert.deepEqual([r.event.allDay, r.event.repeat, r.event.reminderOffsets], [true, null, [60]]);
    const bad = await quick.quickAddEvent(ctx, "شي غريب كثير", { model: said("sorry I cannot").model });
    assert.equal(bad.status, "error");
  });
});

describe("a time that clashes", () => {
  test("is reported with its alternatives; a free time is not; moving an event ignores itself", async () => {
    const ev = await svc.createEvent(ctx, { title: "غدا مع صاحبي", start: { date: "2026-10-13", time: "13:00" }, durationMinutes: 60 });
    const busy = await smart.checkSlot(ctx, { date: "2026-10-13", time: "13:30", durationMinutes: 60 });
    assert.equal(busy.conflicts.length, 1);
    assert.ok(busy.alternatives.length >= 1 && busy.alternatives[0].date >= "2026-10-13");
    assert.deepEqual(await smart.checkSlot(ctx, { date: "2026-10-13", time: "16:00", durationMinutes: 60 }), { conflicts: [], alternatives: [] });
    assert.equal((await smart.checkSlot(ctx, { date: "2026-10-13", time: "13:30", durationMinutes: 60, ignoreId: ev.id })).conflicts.length, 0);
    assert.deepEqual(await smart.checkSlot(ctx, { date: "2026-10-13", time: null, durationMinutes: 60 }), { conflicts: [], alternatives: [] }, "all-day never clashes");
  });
});

describe("undoing a delete", () => {
  test("the event comes back, a series with the single changes it had; nobody else can restore it", async () => {
    const e = await svc.createEvent(ctx, { title: "درس أسبوعي", start: { date: "2026-10-12", time: "09:00" }, repeat: { freq: "WEEKLY", interval: 1 } });
    await svc.updateEvent(ctx, e.id, { title: "درس أسبوعي (اليوم)" }, { mode: "this", date: "2026-10-19" });
    await svc.deleteEvent(ctx, e.id);
    const range = { from: DateTime.fromISO("2026-10-10", { zone: TZ }).toJSDate(), to: DateTime.fromISO("2026-11-02", { zone: TZ }).toJSDate() };
    assert.equal((await svc.listEvents(ctx, range)).filter((x) => x.title.startsWith("درس أسبوعي")).length, 0);
    const other = await db.user.create({ data: { name: "O", email: "quick-o@t.com" } });
    await assert.rejects(svc.restoreEvent({ ...ctx, userId: other.id }, e.id), NotFoundError);
    await svc.restoreEvent(ctx, e.id);
    const back = (await svc.listEvents(ctx, range)).filter((x) => x.title.startsWith("درس أسبوعي")).map((x) => `${x.start.date} ${x.title}`);
    assert.deepEqual(back, ["2026-10-12 درس أسبوعي", "2026-10-19 درس أسبوعي (اليوم)", "2026-10-26 درس أسبوعي"]);
    await assert.rejects(svc.restoreEvent(ctx, e.id), NotFoundError, "not deleted any more");
  });
});
