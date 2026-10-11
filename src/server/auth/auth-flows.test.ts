import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
process.env.RESEND_API_KEY = "test-key"; // email verification only switches on when mail can be sent
process.env.BETTER_AUTH_URL = "http://localhost:3000";

type Mail = { to: string; subject: string; text: string };
const outbox: Mail[] = [];
let auth: typeof import("./auth").auth;
let db: typeof import("@/server/db/client").db;

before(async () => {
  const { setMailer } = await import("@/server/email/send");
  setMailer(async (m) => void outbox.push({ to: m.to, subject: m.subject, text: m.text }));
  ({ auth } = await import("./auth"));
  ({ db } = await import("@/server/db/client"));
});

const ORIGIN = "http://localhost:3000";
/** One person's browser: keeps the cookies Better Auth sets. */
let nextIp = 10;
function browser() {
  const jar = new Map<string, string>();
  const ip = `198.51.100.${nextIp++}`; // each person has their own address, so Better Auth's per-address limits don't make the tests depend on each other
  return {
    async post(path: string, body: unknown) {
      const res = await auth.handler(
        new Request(`${ORIGIN}/api/auth${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": ip, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") },
          body: JSON.stringify(body),
        }),
      );
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(";");
        const i = pair.indexOf("=");
        const [k, v] = [pair.slice(0, i), pair.slice(i + 1)];
        if (/max-age=0/i.test(c) || v === "") jar.delete(k);
        else jar.set(k, v);
      }
      const text = await res.text();
      let json: Record<string, unknown> | null = null;
      try {
        json = JSON.parse(text);
      } catch {
        /* empty body */
      }
      return { status: res.status, json };
    },
    async get(path: string) {
      const res = await auth.handler(new Request(`${ORIGIN}/api/auth${path}`, { headers: { "x-forwarded-for": ip, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") } }));
      return { status: res.status, json: (await res.json().catch(() => null)) as Record<string, unknown> | null };
    },
  };
}
const lastCode = (to: string) => {
  const m = [...outbox].reverse().find((x) => x.to === to);
  const code = m?.text.match(/\n(\d{6})\n/)?.[1];
  assert.ok(code, `a 6-digit code was mailed to ${to}`);
  return code!;
};
const PASSWORD = "Correct-Horse-9";

/** RFC 6238 (what every authenticator app does): HMAC-SHA1 of the 30-second counter, 6 digits. */
function totp(base32: string, at = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of base32.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = crypto.createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, "0");
}

describe("a new account is confirmed with a code sent by email", () => {
  const email = "newbie@t.com";
  test("sign-up sends a code and does not sign in; sign-in is refused until the email is confirmed", async () => {
    const b = browser();
    const r = await b.post("/sign-up/email", { name: "Newbie", email, password: PASSWORD });
    assert.equal(r.status, 200);
    assert.equal(r.json?.token ?? null, null, "no session before the email is confirmed");
    const sent = outbox.filter((m) => m.to === email);
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /\d{6}/, "the code is in the subject, so a phone shows it without opening the mail");
    assert.match(sent[0].text, /OPLEX|Oplex/i);

    const early = await b.post("/sign-in/email", { email, password: PASSWORD });
    assert.equal(early.status, 403);
    assert.equal(early.json?.code, "EMAIL_NOT_VERIFIED");
    assert.ok(outbox.filter((m) => m.to === email).length >= 2, "a fresh code was sent with that answer");
  });
  test("a wrong code is refused, the right one confirms the email and signs the person in", async () => {
    const b = browser();
    const wrong = await b.post("/email-otp/verify-email", { email, otp: "000000" });
    assert.notEqual(wrong.status, 200);
    const ok = await b.post("/email-otp/verify-email", { email, otp: lastCode(email) });
    assert.equal(ok.status, 200);
    const me = await b.get("/get-session");
    assert.equal((me.json as { user?: { email?: string; emailVerified?: boolean } } | null)?.user?.email, email);
    assert.equal((me.json as { user?: { emailVerified?: boolean } } | null)?.user?.emailVerified, true);
    assert.equal((await b.post("/sign-in/email", { email, password: PASSWORD })).status, 200, "and now sign-in works");
  });
  test("a code stops working after too many wrong tries", async () => {
    const b = browser();
    await b.post("/sign-up/email", { name: "Guesser", email: "guess@t.com", password: PASSWORD });
    const real = lastCode("guess@t.com");
    for (let i = 0; i < 6; i++) await b.post("/email-otp/verify-email", { email: "guess@t.com", otp: String(100000 + i) });
    const late = await b.post("/email-otp/verify-email", { email: "guess@t.com", otp: real });
    assert.notEqual(late.status, 200, "even the right code is refused after the attempts ran out");
  });
});

describe("a forgotten password is reset with a code", () => {
  test("request → code → new password; the old one stops working, the new one works", async () => {
    const mail = "forgetful@t.com";
    const b = browser();
    await b.post("/sign-up/email", { name: "F", email: mail, password: PASSWORD });
    await b.post("/email-otp/verify-email", { email: mail, otp: lastCode(mail) });
    const before = outbox.length;
    assert.equal((await browser().post("/email-otp/request-password-reset", { email: mail })).status, 200);
    assert.ok(outbox.length > before, "a reset code was mailed");
    const bad = await browser().post("/email-otp/reset-password", { email: mail, otp: "123456", password: "Another-Pass-1" });
    assert.notEqual(bad.status, 200);
    const done = await browser().post("/email-otp/reset-password", { email: mail, otp: lastCode(mail), password: "Another-Pass-1" });
    assert.equal(done.status, 200);
    assert.notEqual((await browser().post("/sign-in/email", { email: mail, password: PASSWORD })).status, 200, "the old password is dead");
    assert.equal((await browser().post("/sign-in/email", { email: mail, password: "Another-Pass-1" })).status, 200);
  });
  test("asking for a code for an address that has no account reveals nothing and sends nothing", async () => {
    const before = outbox.length;
    const r = await browser().post("/email-otp/request-password-reset", { email: "nobody-here@t.com" });
    assert.equal(r.status, 200);
    assert.equal(outbox.length, before);
  });
});

describe("changing the password from the settings", () => {
  test("needs the current password; the new one works and the old one doesn't", async () => {
    const mail = "changer@t.com";
    const b = browser();
    await b.post("/sign-up/email", { name: "C", email: mail, password: PASSWORD });
    await b.post("/email-otp/verify-email", { email: mail, otp: lastCode(mail) });
    const wrong = await b.post("/change-password", { currentPassword: "not-my-password", newPassword: "Brand-New-Pass-2", revokeOtherSessions: true });
    assert.notEqual(wrong.status, 200);
    const ok = await b.post("/change-password", { currentPassword: PASSWORD, newPassword: "Brand-New-Pass-2", revokeOtherSessions: true });
    assert.equal(ok.status, 200);
    assert.notEqual((await browser().post("/sign-in/email", { email: mail, password: PASSWORD })).status, 200);
    assert.equal((await browser().post("/sign-in/email", { email: mail, password: "Brand-New-Pass-2" })).status, 200);
  });
});

describe("the authenticator app (two-factor)", () => {
  test("enable with the password + the app's first code; then every sign-in asks for a code; a backup code works once", async () => {
    const mail = "secure@t.com";
    const b = browser();
    await b.post("/sign-up/email", { name: "S", email: mail, password: PASSWORD });
    await b.post("/email-otp/verify-email", { email: mail, otp: lastCode(mail) });

    assert.notEqual((await b.post("/two-factor/enable", { password: "wrong-wrong-1" })).status, 200, "the password is asked again");
    const en = await b.post("/two-factor/enable", { password: PASSWORD });
    assert.equal(en.status, 200);
    const uri = String(en.json?.totpURI);
    const secret = new URL(uri).searchParams.get("secret")!;
    const backup = en.json?.backupCodes as string[];
    assert.ok(secret && backup.length >= 5);
    assert.equal((await db.user.findUnique({ where: { email: mail } }))?.twoFactorEnabled, false, "not on until the first code is confirmed");

    assert.notEqual((await b.post("/two-factor/verify-totp", { code: "000000" })).status, 200);
    assert.equal((await b.post("/two-factor/verify-totp", { code: totp(secret) })).status, 200);
    assert.equal((await db.user.findUnique({ where: { email: mail } }))?.twoFactorEnabled, true);

    // a new browser: the password alone is no longer enough
    const c = browser();
    const first = await c.post("/sign-in/email", { email: mail, password: PASSWORD });
    assert.equal(first.json?.twoFactorRedirect, true);
    assert.equal(((await c.get("/get-session")).json as { user?: unknown } | null)?.user ?? null, null, "no session yet");
    assert.notEqual((await c.post("/two-factor/verify-totp", { code: "123456" })).status, 200);
    assert.equal((await c.post("/two-factor/verify-totp", { code: totp(secret) })).status, 200);
    assert.ok(((await c.get("/get-session")).json as { user?: unknown } | null)?.user, "signed in after the code");

    // a lost phone: a backup code gets in, once
    const d = browser();
    await d.post("/sign-in/email", { email: mail, password: PASSWORD });
    assert.equal((await d.post("/two-factor/verify-backup-code", { code: backup[0] })).status, 200);
    const e = browser();
    await e.post("/sign-in/email", { email: mail, password: PASSWORD });
    assert.notEqual((await e.post("/two-factor/verify-backup-code", { code: backup[0] })).status, 200, "the same backup code can't be used twice");
  });
  test("turning it off asks for the password and sign-in goes back to normal", async () => {
    const mail = "secure2@t.com";
    const b = browser();
    await b.post("/sign-up/email", { name: "S2", email: mail, password: PASSWORD });
    await b.post("/email-otp/verify-email", { email: mail, otp: lastCode(mail) });
    const en = await b.post("/two-factor/enable", { password: PASSWORD });
    await b.post("/two-factor/verify-totp", { code: totp(new URL(String(en.json?.totpURI)).searchParams.get("secret")!) });
    assert.notEqual((await b.post("/two-factor/disable", { password: "nope-nope-1" })).status, 200);
    assert.equal((await b.post("/two-factor/disable", { password: PASSWORD })).status, 200);
    const r = await browser().post("/sign-in/email", { email: mail, password: PASSWORD });
    assert.equal(r.status, 200);
    assert.notEqual(r.json?.twoFactorRedirect, true);
  });
});
