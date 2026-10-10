import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
process.env.COST_IN_PER_MTOK = "0.5";
process.env.COST_OUT_PER_MTOK = "2";
process.env.PRO_PRICE_USD = "7";

let db: typeof import("@/server/db/client").db;
let credits: typeof import("./credits");
let admin: typeof import("./admin");
const NOW = new Date("2026-10-20T12:00:00Z");

before(async () => {
  ({ db } = await import("@/server/db/client"));
  credits = await import("./credits");
  admin = await import("./admin");
});

const usage = (userId: string, input: number, output: number, at = NOW) =>
  db.llmUsage.create({ data: { userId, turnId: `t${Math.random()}`, kind: "chat", model: "m", inputTokens: input, cachedTokens: 0, uncachedTokens: input, outputTokens: output, reasoningTokens: 0, totalTokens: input + output, toolCalls: 0, latencyMs: 1, createdAt: at } });

describe("the owner's numbers", () => {
  test("revenue vs. AI cost, who is paying, what the free tier costs, and the open requests", async () => {
    const payer = await db.user.create({ data: { name: "Payer", email: "payer@t.com" } });
    const freeLoader = await db.user.create({ data: { name: "Free", email: "free@t.com" } });
    await credits.grantPro(payer.id, 30, { source: "manual", amountUsd: 7, now: NOW });
    await db.billingEvent.updateMany({ where: { userId: payer.id }, data: { createdAt: NOW } }); // the event was written "now"; the test clock is NOW
    await usage(payer.id, 2_000_000, 500_000); // 2M·0.5 + 0.5M·2 = $2.00
    await usage(freeLoader.id, 4_000_000, 1_000_000); // 4M·0.5 + 1M·2 = $4.00
    const req = await credits.createPaymentRequest(freeLoader.id, "PACK_S", { method: "CliQ", reference: "ref-1" });
    assert.ok(req.ok);

    const o = await admin.adminOverview(NOW);
    assert.equal(o.revenue30d, 7);
    assert.equal(o.aiCost30d, 6);
    assert.equal(o.marginUsd, 1);
    assert.equal(o.freeCost30d, 4, "what the people who never paid cost");
    assert.equal(o.proActive, 1);
    assert.equal(o.mrrUsd, 7);
    assert.equal(o.users >= 2, true);
    assert.equal(o.pending.length, 1);
    assert.equal(o.pending[0].email, "free@t.com");
    assert.equal(o.pending[0].reference, "ref-1");
    assert.equal(o.days.length, 14);
    assert.equal(o.days[13].cost, 6);
    assert.equal(o.days[13].revenue, 7);
    const top = o.people.find((p) => p.email === "free@t.com")!;
    assert.equal(top.plan, "FREE");
    assert.equal(top.cost30d, 4);
    assert.equal(top.paidUsd, 0);
    assert.equal(o.people[0].email, "free@t.com", "sorted by tokens, the biggest first");
  });

  test("old usage and old revenue stay out of the 30-day numbers", async () => {
    const u = await db.user.create({ data: { name: "Old", email: "old@t.com" } });
    const long = new Date(NOW.getTime() - 60 * 86_400_000);
    await usage(u.id, 10_000_000, 0, long);
    await db.billingEvent.create({ data: { userId: u.id, kind: "pack", amountUsd: 12, source: "manual", createdAt: long } });
    const before = await admin.adminOverview(NOW);
    assert.equal(before.people.some((p) => p.email === "old@t.com"), false);
    assert.ok(before.revenueTotal >= 12 + 7);
    assert.equal(before.revenue30d, 7);
  });

  test("finding someone by email ignores case", async () => {
    assert.ok(await admin.findUserByEmail("  PAYER@T.com "));
    assert.equal(await admin.findUserByEmail("nobody@t.com"), null);
  });
});
