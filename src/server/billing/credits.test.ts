import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
process.env.ADMIN_EMAILS = "Boss@Example.com, other@x.com";
process.env.FREE_DAILY_CREDITS = "20";
process.env.PRO_DAILY_CREDITS = "300";
process.env.PRO_PRICE_USD = "7";

let db: typeof import("@/server/db/client").db;
let credits: typeof import("./credits");
let plans: typeof import("./plans");
const TZ = "Asia/Amman";
const NOON = new Date("2026-10-08T09:00:00Z");
const DAY = 86_400_000;

before(async () => {
  ({ db } = await import("@/server/db/client"));
  credits = await import("./credits");
  plans = await import("./plans");
});

let n = 0;
const user = async () => (await db.user.create({ data: { name: "B", email: `bill${n++}@t.com` } })).id;

describe("what a message costs", () => {
  test("plain = 1; careful answers +1; a web search +1; each photo 3; capped", () => {
    assert.equal(plans.messageCost({ photos: 0 }), 1);
    assert.equal(plans.messageCost({ math: true, photos: 0 }), 2);
    assert.equal(plans.messageCost({ deep: true, live: true, photos: 0 }), 3);
    assert.equal(plans.messageCost({ photos: 3 }), 10);
    assert.equal(plans.messageCost({ math: true, photos: 20 }), plans.MAX_MESSAGE_CREDITS);
  });
});

describe("the daily allowance", () => {
  test("a free person gets 20 a day, all-or-nothing, and the next day starts fresh", async () => {
    const id = await user();
    const s0 = await credits.billingStatus(id, TZ, NOON);
    assert.equal(s0.plan, "FREE");
    assert.equal(s0.totalLeft, 20);
    for (let i = 0; i < 18; i++) assert.equal((await credits.consumeCredits(id, TZ, 1, NOON)).ok, true);
    const big = await credits.consumeCredits(id, TZ, 3, NOON); // only 2 left
    assert.equal(big.ok, false);
    assert.equal(big.status.totalLeft, 2, "a message that doesn't fit charges nothing");
    assert.equal((await credits.consumeCredits(id, TZ, 2, NOON)).ok, true);
    const empty = await credits.consumeCredits(id, TZ, 1, NOON);
    assert.equal(empty.ok, false);
    assert.ok(new Date(empty.status.resetsAt) > NOON);
    const tomorrow = new Date(NOON.getTime() + DAY);
    assert.equal((await credits.billingStatus(id, TZ, tomorrow)).totalLeft, 20, "a new local day is a new allowance");
  });

  test("credits come back every 4 hours (00-04, 04-08, …), not once a day", async () => {
    const id = await user();
    await credits.consumeCredits(id, TZ, 20, NOON); // 12:00 in Amman: the 12–16 window, all of it
    const empty = await credits.billingStatus(id, TZ, NOON);
    assert.equal(empty.totalLeft, 0);
    assert.equal(empty.resetsAt, "2026-10-08T13:00:00.000Z", "16:00 in Amman");
    assert.equal((await credits.billingStatus(id, TZ, new Date("2026-10-08T12:59:00Z"))).totalLeft, 0, "15:59 — still the same window");
    assert.equal((await credits.billingStatus(id, TZ, new Date("2026-10-08T13:00:00Z"))).totalLeft, 20, "16:00 — a fresh allowance, the same day");
    const next = await credits.consumeCredits(id, TZ, 7, new Date("2026-10-08T13:30:00Z"));
    assert.equal(next.ok && next.status.dailyLeft, 13);
    assert.equal(next.ok && next.status.resetsAt, "2026-10-08T17:00:00.000Z", "20:00 in Amman");
  });

  test("the day follows the person's timezone, not the server's", async () => {
    const id = await user();
    const lateAmman = new Date("2026-10-08T20:30:00Z"); // 23:30 in Amman, still the 8th
    const afterMidnight = new Date("2026-10-08T21:30:00Z"); // 00:30 in Amman, the 9th
    await credits.consumeCredits(id, TZ, 5, lateAmman);
    assert.equal((await credits.billingStatus(id, TZ, lateAmman)).usedToday, 5);
    assert.equal((await credits.billingStatus(id, TZ, afterMidnight)).usedToday, 0);
  });
});

describe("bought credits and refunds", () => {
  test("packs are used after the day's allowance, never reset, and a failed message is refunded exactly", async () => {
    const id = await user();
    await credits.addCredits(id, 50, { source: "manual", amountUsd: 3 });
    const a = await credits.consumeCredits(id, TZ, 25, NOON); // 20 daily + 5 pack
    assert.ok(a.ok);
    if (a.ok) assert.deepEqual({ d: a.charge.daily, p: a.charge.pack }, { d: 20, p: 5 });
    assert.equal((await credits.billingStatus(id, TZ, NOON)).packCredits, 45);
    if (a.ok) await credits.refundCredits(id, a.charge);
    const s = await credits.billingStatus(id, TZ, NOON);
    assert.equal(s.packCredits, 50);
    assert.equal(s.usedToday, 0);
    assert.equal((await credits.billingStatus(id, TZ, new Date(NOON.getTime() + 5 * DAY))).packCredits, 50, "packs don't expire with the day");
  });
});

describe("Pro", () => {
  test("Pro raises the limits until it ends; extending adds to the remaining time", async () => {
    const id = await user();
    const until = await credits.grantPro(id, 30, { source: "manual", amountUsd: 7, now: NOON });
    assert.equal(until.getTime(), NOON.getTime() + 30 * DAY);
    const s = await credits.billingStatus(id, TZ, NOON);
    assert.equal(s.plan, "PRO");
    assert.equal(s.dailyLimit, 300);
    assert.equal(s.maxPhotos, 20);
    assert.equal(s.activity, true);
    const again = await credits.grantPro(id, 30, { source: "manual", amountUsd: 7, now: new Date(NOON.getTime() + 10 * DAY) });
    assert.equal(again.getTime(), NOON.getTime() + 60 * DAY, "renewing early keeps the days that were left");
    const later = await credits.billingStatus(id, TZ, new Date(NOON.getTime() + 61 * DAY));
    assert.equal(later.plan, "FREE", "when it ends the person is back on the free plan");
    assert.equal(later.maxPhotos, 3);
    assert.equal(later.activity, false);
  });
});

describe("«I paid» requests", () => {
  test("approving activates what was paid for and records the revenue; rejecting changes nothing", async () => {
    const id = await user();
    const r = await credits.createPaymentRequest(id, "PRO_MONTH", { method: "CliQ", reference: "Ahmad 12:30" });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal((await credits.decidePaymentRequest(r.id, true, "boss@example.com")).ok, true);
    assert.equal((await credits.billingStatus(id, TZ)).plan, "PRO");
    const ev = await db.billingEvent.findFirstOrThrow({ where: { userId: id } });
    assert.equal(ev.amountUsd, 7);
    assert.equal(ev.kind, "pro_month");
    assert.equal((await credits.decidePaymentRequest(r.id, true, "x")).ok, false, "a request is decided once");

    const id2 = await user();
    const pack = await credits.createPaymentRequest(id2, "PACK_S", {});
    if (pack.ok) await credits.decidePaymentRequest(pack.id, false, "boss@example.com");
    assert.equal((await credits.billingStatus(id2, TZ)).packCredits, 0);
    assert.equal(await db.billingEvent.count({ where: { userId: id2 } }), 0);
  });

  test("no more than three open requests per person", async () => {
    const id = await user();
    for (let i = 0; i < 3; i++) assert.ok((await credits.createPaymentRequest(id, "PACK_S", {})).ok);
    assert.equal((await credits.createPaymentRequest(id, "PACK_S", {})).ok, false);
  });

  test("only listed emails are admins (case-insensitive)", () => {
    assert.equal(plans.isAdminEmail("boss@example.com"), true);
    assert.equal(plans.isAdminEmail("OTHER@x.com"), true);
    assert.equal(plans.isAdminEmail("someone@else.com"), false);
    assert.equal(plans.isAdminEmail(null), false);
  });
});
