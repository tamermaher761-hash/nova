import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let buildTools: typeof import("./tools").buildTools;
let ctx: import("@/server/services/context").ServiceContext;
let conversationId: string;
const NOW = new Date("2026-10-14T09:00:00Z"); // Wed 12:00 Amman
const TZ = "Asia/Amman";

before(async () => {
  ({ db } = await import("@/server/db/client"));
  ({ buildTools } = await import("./tools"));
  const u = await db.user.create({ data: { name: "Maher", email: "life@t.com" } });
  await db.userPreference.create({ data: { userId: u.id, timezone: TZ } });
  conversationId = (await db.conversation.create({ data: { userId: u.id } })).id;
  ctx = { userId: u.id, timezone: TZ, actor: "AI", now: NOW };
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = async (name: string, input: Record<string, unknown>): Promise<any> => {
  const tools = buildTools(ctx, { conversationId, confirmationMode: "SMART" }) as unknown as Record<string, { execute: (i: unknown, o: unknown) => Promise<unknown> }>;
  return tools[name].execute(input, { toolCallId: "x", messages: [], context: {} });
};

describe("budgets", () => {
  test("an expense that brings a budget close to its limit comes back with an alert; staying low does not", async () => {
    assert.equal((await run("set_budget", { amount: 100, category: "FOOD" })).status, "done");
    const low = await run("add_expense", { amount: 20, category: "FOOD", merchant: "مطعم", date: "2026-10-14" });
    assert.equal(low.budget_alerts, undefined);
    const high = await run("add_expense", { amount: 65, category: "FOOD", merchant: "مطعم", date: "2026-10-14" });
    assert.equal(high.budget_alerts?.[0].state, "near");
    assert.equal(high.budget_alerts[0].percent, 85);
    const over = await run("add_expense", { amount: 30, category: "FOOD", date: "2026-10-14" });
    assert.equal(over.budget_alerts?.[0].state, "over");
    const other = await run("add_expense", { amount: 5, category: "TRANSPORT", date: "2026-10-14" });
    assert.equal(other.budget_alerts, undefined, "another category is not affected");
  });
  test("list_budgets shows spent and remaining; setting again changes it; removing deletes it", async () => {
    const r = await run("list_budgets", {});
    assert.deepEqual([r.budgets[0].spent, r.budgets[0].limit, r.budgets[0].remaining], [115, 100, -15]);
    await run("set_budget", { amount: 200, category: "FOOD" });
    const again = await run("list_budgets", {});
    assert.equal(again.budgets.length, 1);
    assert.equal(again.budgets[0].state, "ok");
    await run("remove_budget", { category: "FOOD" });
    assert.equal((await run("list_budgets", {})).budgets.length, 0);
  });
  test("update_expense fixes an amount", async () => {
    const first = await db.expense.findFirst({ where: { userId: ctx.userId, category: "TRANSPORT" } });
    await run("update_expense", { expense_id: first!.id, amount: 7 });
    assert.equal(Number((await db.expense.findUniqueOrThrow({ where: { id: first!.id } })).amount), 7);
  });
});

describe("lists and notes", () => {
  test("«التسوق» finds «قائمة التسوق»; duplicates are skipped; items tick and clear", async () => {
    const a = await run("add_to_list", { list: "قائمة التسوق", items: ["حليب", "بيض", "خبز"] });
    assert.equal(a.status, "done");
    const b = await run("add_to_list", { list: "التسوق", items: ["حليب", "جبنة"] });
    assert.deepEqual(b.list.open.map((i: { text: string }) => i.text), ["حليب", "بيض", "خبز", "جبنة"]);
    assert.equal(await db.userList.count({ where: { userId: ctx.userId } }), 1);
    const c = await run("update_list", { list: "التسوق", action: "check", matches: ["حليب", "خبز"] });
    assert.deepEqual(c.list.done.map((i: { text: string }) => i.text), ["حليب", "خبز"]);
    await run("clear_done_items", { list: "التسوق" });
    assert.deepEqual((await run("show_lists", { list: "التسوق" })).list.open.map((i: { text: string }) => i.text), ["بيض", "جبنة"]);
    assert.equal((await run("show_lists", {})).lists[0].open, 2);
  });
  test("deleting a list needs a click", async () => {
    const r = await run("delete_list", { list: "التسوق" });
    assert.equal(r.status, "needs_confirmation");
  });
  test("notes are saved and found by words", async () => {
    await run("save_note", { title: "وصفة", content: "كبسة: 3 أكواب رز، 5 أكواب مي" });
    const f = await run("find_notes", { query: "رز" });
    assert.equal(f.notes.length, 1);
    assert.equal(f.notes[0].title, "وصفة");
  });
});

describe("habits", () => {
  test("a streak counts consecutive days back from today (or yesterday); undo removes a day", async () => {
    await run("create_habit", { name: "رياضة" });
    assert.equal((await run("create_habit", { name: "رياضة" })).status, "done", "creating twice is harmless");
    assert.equal(await db.habit.count({ where: { userId: ctx.userId } }), 1);
    for (const d of ["2026-10-12", "2026-10-13"]) await run("log_habit", { habit: "رياضة", date: d });
    let h = (await run("list_habits", {})).habits[0];
    assert.deepEqual([h.doneToday, h.streak], [false, 2], "today is still open, the streak holds");
    await run("log_habit", { habit: "رياضة" });
    h = (await run("list_habits", {})).habits[0];
    assert.deepEqual([h.doneToday, h.streak, h.last7], [true, 3, 3]);
    await run("log_habit", { habit: "رياضة", date: "2026-10-13", done: false });
    h = (await run("list_habits", {})).habits[0];
    assert.equal(h.streak, 1);
    const future = await run("log_habit", { habit: "رياضة", date: "2026-10-20" });
    assert.equal(future.error, "invalid_input");
  });
});

describe("daily_brief", () => {
  test("gathers the agenda, tasks, spending, habits and open lists in one go", async () => {
    await db.event.create({ data: { userId: ctx.userId, title: "اجتماع", startAt: new Date("2026-10-14T13:00:00Z"), endAt: new Date("2026-10-14T14:00:00Z"), timezone: TZ } });
    await run("add_to_list", { list: "مهام البيت", items: ["كنس"] });
    const b = await run("daily_brief", { kind: "today" });
    assert.match(b.events[0], /اجتماع/);
    assert.ok(b.habits[0].includes("رياضة"));
    assert.ok(b.open_lists.some((l: string) => l.includes("مهام البيت")));
    assert.ok(b.spending.length >= 1);
    const w = await run("daily_brief", { kind: "week_review" });
    assert.equal(typeof w.tasks_completed, "number");
  });
});
