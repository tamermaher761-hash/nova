import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import webpush from "web-push";
import { setupTestDatabase } from "@/test/db";

// Real VAPID keys for the test process (push is optional in the app; here we turn it on).
const keys = webpush.generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = keys.publicKey;
process.env.VAPID_PRIVATE_KEY = keys.privateKey;

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let push: typeof import("./push");

// A fake push service: builds the exact HTTP request web-push would send, records it;
// "/gone" behaves like a browser that unsubscribed (410).
const hits: { path: string; auth: string; encoding: string; bytes: number }[] = [];
const base = "https://push.example.test";

const browserKeys = () => {
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  return { p256dh: ecdh.getPublicKey().toString("base64url"), auth: crypto.randomBytes(16).toString("base64url") };
};

before(async () => {
  ({ db } = await import("@/server/db/client"));
  push = await import("./push");
  push.transport.send = async (sub, payload, options) => {
    const req: webpush.RequestDetails = webpush.generateRequestDetails(sub, payload ?? undefined, { ...options, vapidDetails: { subject: "mailto:t@test", publicKey: keys.publicKey, privateKey: keys.privateKey } });
    const path = new URL(req.endpoint).pathname;
    const h = req.headers as Record<string, string>;
    hits.push({ path, auth: String(h.Authorization), encoding: String(h["Content-Encoding"]), bytes: (req.body as unknown as Buffer).length });
    if (path === "/gone") throw Object.assign(new Error("gone"), { statusCode: 410 });
    return { statusCode: 201, body: "", headers: {} };
  };
});

describe("web push", () => {
  test("sends an encrypted, VAPID-signed message to every device; drops dead ones", async () => {
    const u = await db.user.create({ data: { name: "P", email: "p@test.com" } });
    await push.saveSubscription(u.id, { endpoint: `${base}/phone`, keys: browserKeys() });
    await push.saveSubscription(u.id, { endpoint: `${base}/gone`, keys: browserKeys() });

    const r = await push.sendPush(u.id, { title: "Oplex", body: "موعد الدكتور بعد ساعة", url: "/chat" });
    assert.deepEqual(r, { sent: 1, failed: 1 });
    const phone = hits.find((h) => h.path === "/phone")!;
    assert.match(phone.auth, /^vapid t=.+, k=/);
    assert.equal(phone.encoding, "aes128gcm");
    assert.ok(phone.bytes > 50, "payload is encrypted, not plaintext");
    assert.equal(await db.pushSubscription.count({ where: { userId: u.id } }), 1, "410 subscription removed");
  });

  test("an endpoint re-subscribed by another account moves to that account", async () => {
    const a = await db.user.create({ data: { name: "A", email: "pa@test.com" } });
    const b = await db.user.create({ data: { name: "B", email: "pb@test.com" } });
    const k = browserKeys();
    await push.saveSubscription(a.id, { endpoint: `${base}/shared`, keys: k });
    await push.saveSubscription(b.id, { endpoint: `${base}/shared`, keys: k });
    assert.equal(await db.pushSubscription.count({ where: { userId: a.id } }), 0);
    assert.equal(await db.pushSubscription.count({ where: { userId: b.id } }), 1);
  });
});
