import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";
import { NotFoundError, ValidationError } from "@/server/errors";
import type { ServiceContext as Ctx } from "./context";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let svc: typeof import("./expense.service");
const NOW = new Date("2026-10-15T09:00:00Z"); // 12:00 in Amman
let alice: Ctx;
let bob: Ctx;

before(async () => {
  ({ db } = await import("@/server/db/client"));
  svc = await import("./expense.service");
  const a = await db.user.create({ data: { name: "Alice", email: "ea@test.com" } });
  const b = await db.user.create({ data: { name: "Bob", email: "eb@test.com" } });
  alice = { userId: a.id, timezone: "Asia/Amman", actor: "USER", now: NOW };
  bob = { userId: b.id, timezone: "Asia/Amman", actor: "USER", now: NOW };
});

describe("expenses", () => {
  test("add: exact amounts, today by default, the local day and time come back; bad amounts are refused", async () => {
    const e = await svc.addExpense(alice, { amount: 4.75, merchant: "Starbucks", category: "FOOD" });
    assert.deepEqual([e.amount, e.currency, e.kind, e.date, e.time, e.source], [4.75, "JOD", "EXPENSE", "2026-10-15", "12:00", "MANUAL"]);
    await assert.rejects(svc.addExpense(alice, { amount: 0 }), ValidationError);
    await assert.rejects(svc.addExpense(alice, { amount: -3 }), ValidationError);
    assert.equal((await svc.addExpense({ ...alice, actor: "AI" }, { amount: 1 })).source, "AI_CHAT", "said to the assistant");
  });
  test("a day given in the past keeps that day; fils are not lost to floating point", async () => {
    const e = await svc.addExpense(alice, { amount: 0.1 + 0.2, date: "2026-10-01", category: "BILLS", merchant: "Zain" });
    assert.equal(e.amount, 0.3);
    assert.equal(e.date, "2026-10-01");
  });
  test("list filters by range, category and words, newest first; nobody sees another person's", async () => {
    await svc.addExpense(bob, { amount: 99, merchant: "Secret Shop" });
    const month = await svc.listExpenses(alice, { from: "2026-10-01", to: "2026-10-31" });
    assert.ok(month.length >= 3 && month.every((x) => x.merchant !== "Secret Shop"));
    assert.ok(month.every((x, i) => i === 0 || month[i - 1].date >= x.date));
    assert.deepEqual((await svc.listExpenses(alice, { category: "BILLS" })).map((x) => x.merchant), ["Zain"]);
    assert.equal((await svc.listExpenses(alice, { search: "starbu" })).length, 1);
    assert.equal((await svc.listExpenses(alice, { from: "2026-09-01", to: "2026-09-30" })).length, 0);
  });
  test("summary: totals per category with shares, top places, income apart from spending", async () => {
    await svc.addExpense(alice, { amount: 500, kind: "INCOME", category: "SALARY", date: "2026-10-02", merchant: "Employer" });
    await svc.addExpense(alice, { amount: 20, category: "FOOD", merchant: "Starbucks", date: "2026-10-10" });
    const s = await svc.summarize(alice, "2026-10-01", "2026-10-31");
    const jod = s.currencies[0];
    assert.equal(jod.currency, "JOD");
    assert.equal(jod.income, 500);
    assert.equal(jod.spent, 24.75 + 0.3 + 1);
    assert.equal(jod.byCategory[0].category, "FOOD");
    assert.equal(jod.byCategory.reduce((n, c) => n + c.share, 0) >= 99, true);
    assert.equal(jod.topMerchants[0].merchant, "Starbucks");
    assert.equal(jod.topMerchants[0].times, 2);
    assert.equal(jod.net, 500 - jod.spent);
    assert.equal(jod.biggest?.amount, 20);
  });
  test("a second currency is its own block", async () => {
    await svc.addExpense(alice, { amount: 30, currency: "usd", merchant: "Amazon", category: "SHOPPING" });
    const s = await svc.summarize(alice, "2026-10-01", "2026-10-31");
    assert.deepEqual(s.currencies.map((c) => c.currency).sort(), ["JOD", "USD"]);
  });
  test("update and delete only touch your own", async () => {
    const e = await svc.addExpense(alice, { amount: 7, merchant: "Old" });
    assert.equal((await svc.updateExpense(alice, e.id, { merchant: "New", amount: 8 })).amount, 8);
    await assert.rejects(svc.updateExpense(bob, e.id, { amount: 1 }), NotFoundError);
    await assert.rejects(svc.deleteExpense(bob, e.id), NotFoundError);
    await svc.deleteExpense(alice, e.id);
    assert.equal((await svc.listExpenses(alice, { search: "New" })).length, 0);
  });
  test("month range", () => {
    assert.deepEqual(svc.monthRange("2026-02", "Asia/Amman"), { from: "2026-02-01", to: "2026-02-28" });
    assert.throws(() => svc.monthRange("nope", "Asia/Amman"), ValidationError);
  });
});

describe("bank text messages become expenses", () => {
  const sms = "Purchase of JOD 12.500 at CARREFOUR AMMAN on 12/10/2026";
  test("added once; the same message again is a duplicate; the text itself is not stored", async () => {
    const a = await svc.importSms(alice, sms);
    assert.equal(a.status, "added");
    if (a.status === "added") assert.deepEqual([a.expense.amount, a.expense.merchant, a.expense.date, a.expense.source, a.expense.category], [12.5, "Carrefour Amman", "2026-10-12", "SMS", "GROCERIES"]);
    assert.equal((await svc.importSms(alice, sms)).status, "duplicate");
    assert.equal((await svc.importSms(bob, sms)).status, "added", "another person's phone sent the same words: theirs");
    const rows = JSON.stringify(await db.expense.findMany({ where: { userId: alice.userId } }));
    assert.doesNotMatch(rows, /CARREFOUR AMMAN on 12/);
  });
  test("codes and offers are ignored; a message the rules can't read goes to the fallback", async () => {
    assert.deepEqual(await svc.importSms(alice, "رمز التحقق 123456"), { status: "ignored", reason: "otp" });
    assert.equal((await svc.importSms(alice, "حياكم الله! كل عام وأنتم بخير")).status, "ignored");
    const odd = "عملية رقم 88: 17.5 JOD تم صرفها لـ كافيه الحارة";
    const r = await svc.importSms(alice, odd, { fallback: async () => ({ kind: "EXPENSE", amount: 17.5, currency: "JOD", merchant: "كافيه الحارة", category: "FOOD" }) });
    assert.equal(r.status, "added");
  });
});
