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

test("the welcome intro shows once per Pro period: not for free, not after it was seen, not on a renewal, again after a lapse", async () => {
  const u = await db.user.create({ data: { name: "P", email: "intro@t.com" } });
  const T0 = new Date("2026-10-20T10:00:00Z");
  assert.equal((await credits.billingStatus(u.id, "UTC", T0)).proIntro, false, "free: nothing to welcome");

  await credits.grantPro(u.id, 30, { source: "manual", amountUsd: 7, now: T0 });
  assert.equal((await credits.billingStatus(u.id, "UTC", T0)).proIntro, true, "the first time in Pro");

  await credits.markProIntroSeen(u.id, new Date(T0.getTime() + 1000));
  assert.equal((await credits.billingStatus(u.id, "UTC", new Date(T0.getTime() + 5000))).proIntro, false, "seen");

  await credits.grantPro(u.id, 30, { source: "manual", amountUsd: 7, now: new Date(T0.getTime() + 10 * 86_400_000) });
  assert.equal((await credits.billingStatus(u.id, "UTC", new Date(T0.getTime() + 10 * 86_400_000 + 5000))).proIntro, false, "a renewal of a running Pro is not a new welcome");

  const later = new Date(T0.getTime() + 90 * 86_400_000); // Pro ran out long ago
  assert.equal((await credits.billingStatus(u.id, "UTC", later)).proIntro, false, "free again");
  await credits.grantPro(u.id, 30, { source: "manual", amountUsd: 7, now: later });
  await db.billing.update({ where: { userId: u.id }, data: { proIntroAt: new Date(T0.getTime() + 5000) } }); // the old «seen» is from the first period
  assert.equal((await credits.billingStatus(u.id, "UTC", new Date(later.getTime() + 5000))).proIntro, true, "a new Pro period is welcomed again");
});

test("the goodbye shows once after Pro ends (it ran out, or an admin took it away), never to someone who never had Pro, and again after the next Pro period ends", async () => {
  const never = await db.user.create({ data: { name: "N", email: "never@t.com" } });
  const T0 = new Date("2026-11-01T10:00:00Z");
  assert.equal((await credits.billingStatus(never.id, "UTC", T0)).proEnded, false, "never had Pro");

  const u = await db.user.create({ data: { name: "G", email: "goodbye@t.com" } });
  await credits.grantPro(u.id, 30, { source: "manual", amountUsd: 7, now: T0 });
  assert.equal((await credits.billingStatus(u.id, "UTC", T0)).proEnded, false, "still in Pro");

  const after = new Date(T0.getTime() + 31 * 86_400_000);
  assert.equal((await credits.billingStatus(u.id, "UTC", after)).proEnded, true, "it ran out");
  await credits.markProOutroSeen(u.id, new Date(after.getTime() + 1000));
  assert.equal((await credits.billingStatus(u.id, "UTC", new Date(after.getTime() + 5000))).proEnded, false, "seen");

  const T2 = new Date(T0.getTime() + 60 * 86_400_000);
  await credits.grantPro(u.id, 30, { source: "manual", amountUsd: 7, now: T2 });
  assert.equal((await credits.billingStatus(u.id, "UTC", T2)).proEnded, false, "Pro again");
  await db.billing.update({ where: { userId: u.id }, data: { proUntil: null } }); // an admin takes it away
  assert.equal((await credits.billingStatus(u.id, "UTC", new Date(T2.getTime() + 86_400_000))).proEnded, true, "taken away: the goodbye again");
});
