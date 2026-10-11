import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();

describe("SMTP settings", async () => {
  const { smtpSettings, codeEmail } = await import("./send");
  test("Gmail needs only the address and the app password; Google's spaced groups are accepted", () => {
    assert.deepEqual(smtpSettings({ SMTP_USER: "me@gmail.com", SMTP_PASS: "abcd efgh ijkl mnop" }), { host: "smtp.gmail.com", port: 465, secure: true, user: "me@gmail.com", pass: "abcdefghijklmnop" });
  });
  test("another provider needs a host; 587 means STARTTLS, not implicit TLS; nothing set means no SMTP", () => {
    assert.equal(smtpSettings({ SMTP_USER: "a@brand.com", SMTP_PASS: "x" }), null, "no host, not Gmail");
    assert.deepEqual(smtpSettings({ SMTP_USER: "a@brand.com", SMTP_PASS: "x", SMTP_HOST: "smtp.brand.com", SMTP_PORT: "587" }), { host: "smtp.brand.com", port: 587, secure: false, user: "a@brand.com", pass: "x" });
    assert.equal(smtpSettings({}), null);
    assert.equal(smtpSettings({ SMTP_USER: "me@gmail.com" }), null, "a user without a password");
  });
  test("the code email carries the code in subject, text and html, in Arabic and English, and escapes what it is given", () => {
    const m = codeEmail("x@y.com", "123456", "forget-password", 10);
    assert.match(m.subject, /123456/);
    for (const part of [m.text, m.html]) assert.match(part, /123456/);
    assert.match(m.html, /dir="rtl"/);
    assert.match(m.text, /password reset code/i);
    assert.doesNotMatch(codeEmail("x@y.com", "<b>1</b>", "sign-in", 5).html, /<b>1<\/b>/);
  });
});

/** A tiny SMTP server that accepts one message and keeps it, so the real send path (nodemailer → a socket) is exercised. */
function fakeSmtp() {
  const got: { from?: string; to?: string; data?: string; auth?: string }[] = [];
  const server = net.createServer((sock) => {
    let mode: "cmd" | "data" = "cmd";
    let buf = "";
    const cur: { from?: string; to?: string; data?: string; auth?: string } = {};
    const say = (s: string) => sock.write(`${s}\r\n`);
    say("220 fake ESMTP");
    sock.on("data", (d) => {
      buf += d.toString("utf8");
      for (;;) {
        if (mode === "data") {
          const end = buf.indexOf("\r\n.\r\n");
          if (end < 0) return;
          cur.data = buf.slice(0, end);
          buf = buf.slice(end + 5);
          mode = "cmd";
          got.push({ ...cur });
          say("250 queued");
          continue;
        }
        const nl = buf.indexOf("\r\n");
        if (nl < 0) return;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        const up = line.toUpperCase();
        if (up.startsWith("EHLO")) sock.write("250-fake\r\n250 AUTH PLAIN LOGIN\r\n");
        else if (up.startsWith("AUTH PLAIN")) {
          cur.auth = Buffer.from(line.split(" ")[2] ?? "", "base64").toString().replace(/\0/g, "|");
          say("235 ok");
        } else if (up.startsWith("MAIL FROM")) {
          cur.from = line;
          say("250 ok");
        } else if (up.startsWith("RCPT TO")) {
          cur.to = line;
          say("250 ok");
        } else if (up === "DATA") {
          mode = "data";
          say("354 go");
        } else if (up === "QUIT") {
          say("221 bye");
          sock.end();
        } else say("250 ok");
      }
    });
  });
  return { server, got };
}

describe("sending through SMTP", () => {
  const smtp = fakeSmtp();
  after(() => smtp.server.close());
  test("a code email goes out through the configured SMTP server, from the account's own address", async () => {
    await new Promise<void>((r) => smtp.server.listen(0, "127.0.0.1", r));
    const port = (smtp.server.address() as net.AddressInfo).port;
    Object.assign(process.env, { SMTP_USER: "oplex.test@example.com", SMTP_PASS: "secret-app-pass", SMTP_HOST: "127.0.0.1", SMTP_PORT: String(port) });
    delete process.env.RESEND_API_KEY;
    const { sendEmail, codeEmail, emailEnabled } = await import("./send");
    assert.equal(emailEnabled(), true, "SMTP alone turns email verification on");
    await sendEmail(codeEmail("person@example.com", "654321", "email-verification", 10));
    assert.equal(smtp.got.length, 1);
    assert.match(smtp.got[0].to ?? "", /person@example\.com/);
    assert.match(smtp.got[0].from ?? "", /oplex\.test@example\.com/);
    assert.match(smtp.got[0].auth ?? "", /oplex\.test@example\.com\|secret-app-pass/);
    assert.match(smtp.got[0].data ?? "", /654321/);
  });
});
