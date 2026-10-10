import { before, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();

let db: typeof import("@/server/db/client").db;
let credits: typeof import("./credits");

before(async () => {
  ({ db } = await import("@/server/db/client"));
  credits = await import("./credits");
});

test("approving the same request twice at once grants only once, and nothing hangs", async () => {
  const u = await db.user.create({ data: { name: "S", email: "s@t.com" } });
  const r = await credits.createPaymentRequest(u.id, "PACK_S", {});
  assert.ok(r.ok);
  const t0 = Date.now();
  const [a, b] = await Promise.all([credits.decidePaymentRequest(r.id, true, "a"), credits.decidePaymentRequest(r.id, true, "a")]);
  assert.equal([a, b].filter((x) => x.ok).length, 1, "one wins");
  const bill = await db.billing.findUnique({ where: { userId: u.id } });
  assert.equal(bill?.packCredits, 200);
  assert.ok(Date.now() - t0 < 3000, "fast");
});

test("spending credits while an approval writes does not hang", async () => {
  const u = await db.user.create({ data: { name: "S2", email: "s2@t.com" } });
  const r = await credits.createPaymentRequest(u.id, "PRO_MONTH", {});
  assert.ok(r.ok);
  const t0 = Date.now();
  await Promise.all([credits.decidePaymentRequest(r.id, true, "a"), ...Array.from({ length: 8 }, () => credits.consumeCredits(u.id, "UTC", 1))]);
  assert.ok(Date.now() - t0 < 3000, `took ${Date.now() - t0}ms`);
});
