import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();

let db: typeof import("@/server/db/client").db;
let settings: typeof import("./settings");
let users: typeof import("./users");
let credits: typeof import("@/server/billing/credits");

before(async () => {
  ({ db } = await import("@/server/db/client"));
  settings = await import("./settings");
  users = await import("./users");
  credits = await import("@/server/billing/credits");
});

describe("settings the owner changes while it runs", () => {
  test("a saved limit wins over the default and applies to the next message; clearing it goes back", async () => {
    const u = await db.user.create({ data: { name: "L", email: "limit@t.com" } });
    const base = await credits.billingStatus(u.id, "UTC");
    assert.equal(base.dailyLimit, settings.SETTING_DEFAULTS.freeDailyCredits);

    await settings.saveSettings({ freeDailyCredits: 5, freeMaxPhotos: 1 });
    const low = await credits.billingStatus(u.id, "UTC");
    assert.equal(low.dailyLimit, 5);
    assert.equal(low.maxPhotos, 1);
    assert.equal((await credits.consumeCredits(u.id, "UTC", 6)).ok, false, "6 doesn't fit in 5");
    assert.equal((await credits.consumeCredits(u.id, "UTC", 5)).ok, true);

    await settings.saveSettings({ freeDailyCredits: settings.SETTING_DEFAULTS.freeDailyCredits, freeMaxPhotos: settings.SETTING_DEFAULTS.freeMaxPhotos });
    assert.equal((await db.appSetting.count()), 0, "values equal to the default aren't stored");
  });

  test("nonsense is ignored, text is trimmed to size, maintenance and announcement round-trip", async () => {
    const s = await settings.saveSettings({ guestMessages: -3 as number, announcement: "x".repeat(500), maintenance: true });
    assert.equal(s.guestMessages, settings.SETTING_DEFAULTS.guestMessages, "a negative number is refused");
    assert.equal(s.announcement.length, 200);
    assert.equal(s.maintenance, true);
    const off = await settings.saveSettings({ maintenance: false, announcement: "" });
    assert.equal(off.maintenance, false);
    assert.equal(off.announcement, "");
  });
});

describe("pages under maintenance", () => {
  test("closed pages round-trip; unknown names are dropped; opening them again leaves nothing stored", async () => {
    const s = await settings.saveSettings({ pagesDown: ["tasks", "expenses", "nonsense", "tasks"], pagesMessage: "نحدّث المصاريف" });
    assert.deepEqual(s.pagesDown, ["tasks", "expenses"]);
    assert.equal(s.pagesMessage, "نحدّث المصاريف");
    const open = await settings.saveSettings({ pagesDown: [], pagesMessage: settings.SETTING_DEFAULTS.pagesMessage });
    assert.deepEqual(open.pagesDown, []);
    assert.equal(await db.appSetting.count({ where: { key: { in: ["pagesDown", "pagesMessage"] } } }), 0);
  });
  test("a path belongs to its page, never to a lookalike or to the admin area", async () => {
    const { pageKeyOf } = await import("@/lib/maintenance-pages");
    assert.equal(pageKeyOf("/tasks"), "tasks");
    assert.equal(pageKeyOf("/chat/abc123"), "chat");
    assert.equal(pageKeyOf("/tasksfoo"), null);
    assert.equal(pageKeyOf("/admin/settings"), null);
    assert.equal(pageKeyOf("/"), null);
  });
});

describe("finding and reading accounts", () => {
  test("search, filters, and the account page's numbers", async () => {
    const a = await db.user.create({ data: { name: "Alice Pro", email: "alice@t.com" } });
    const b = await db.user.create({ data: { name: "Bob", email: "bob@t.com", suspendedAt: new Date(), suspendedReason: "spam" } });
    await credits.grantPro(a.id, 30, { source: "manual", amountUsd: 7 });
    await credits.addCredits(b.id, 50, { source: "manual", amountUsd: 3 });

    assert.deepEqual((await users.listUsers({ q: "ALICE" })).rows.map((r) => r.email), ["alice@t.com"]);
    assert.equal((await users.listUsers({ filter: "pro" })).rows.every((r) => r.plan === "PRO"), true);
    assert.deepEqual((await users.listUsers({ filter: "suspended" })).rows.map((r) => r.email), ["bob@t.com"]);
    assert.equal((await users.listUsers({ filter: "packs" })).rows[0].packCredits, 50);
    assert.equal((await users.listUsers({ q: "nobody-here" })).total, 0);

    const d = await users.userDetail(a.id);
    assert.ok(d);
    assert.equal(d.plan, "PRO");
    assert.equal(d.events.length, 1);
    assert.equal(d.user.suspendedAt, null);
    assert.equal((await users.userDetail(b.id))?.user.suspendedReason, "spam");
    assert.equal(await users.userDetail("missing"), null);
  });

  test("deleting an account removes what it owns", async () => {
    const u = await db.user.create({ data: { name: "Gone", email: "gone@t.com" } });
    await credits.addCredits(u.id, 10, { source: "manual", amountUsd: 1 });
    await db.user.delete({ where: { id: u.id } });
    assert.equal(await db.billing.count({ where: { userId: u.id } }), 0);
    assert.equal(await db.billingEvent.count({ where: { userId: u.id } }), 0);
  });

  test("the audit log keeps the newest first", async () => {
    await settings.audit("me@t.com", "user.suspend", "x@t.com", "spam");
    await settings.audit("me@t.com", "settings.save");
    const log = await users.recentAudit(5);
    assert.equal(log[0].action, "settings.save");
    assert.equal(log[1].target, "x@t.com");
  });
});
