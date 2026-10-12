import "server-only";

import nodemailer from "nodemailer";
import { logError } from "@/server/admin/errors";

/**
 * Sending email, two ways (the first one configured wins):
 *  • Resend (https://resend.com) — RESEND_API_KEY; needs your own domain to reach everyone;
 *  • SMTP — SMTP_USER + SMTP_PASS (+ SMTP_HOST / SMTP_PORT): no domain needed. With a Gmail address it is just the address and an
 *    "app password" (Google account → Security → 2-Step Verification → App passwords); about 500 mails a day.
 * With neither, nothing is sent: in development the message is printed in the server console (so the codes can be read there), and
 * email verification stays OFF (see emailEnabled) — an app that cannot send mail must not lock people out waiting for a code.
 */
export type Mail = { to: string; subject: string; html: string; text: string };

/** EMAIL_LOG_ONLY=1 prints mail in the server log instead of sending it (a staging / local production run), and counts as «email works». */
export type SmtpSettings = { host: string; port: number; secure: boolean; user: string; pass: string };
/** The SMTP settings from the environment, or null when SMTP_USER / SMTP_PASS aren't both set. Gmail needs only those two. */
export function smtpSettings(e: Record<string, string | undefined> = process.env): SmtpSettings | null {
  const user = e.SMTP_USER?.trim();
  const pass = e.SMTP_PASS?.replace(/\s+/g, ""); // Google shows app passwords in groups of four: «abcd efgh ijkl mnop»
  if (!user || !pass) return null;
  const gmail = /@(gmail|googlemail)\.com$/i.test(user);
  const host = e.SMTP_HOST?.trim() || (gmail ? "smtp.gmail.com" : "");
  if (!host) return null;
  const port = Number(e.SMTP_PORT) || 465;
  return { host, port, secure: port === 465, user, pass };
}

export const emailEnabled = () => Boolean(process.env.RESEND_API_KEY?.trim()) || smtpSettings() !== null || process.env.EMAIL_LOG_ONLY === "1";

type Sender = (mail: Mail) => Promise<void>;
let override: Sender | null = null;
/** Tests replace the sender with a function that records what would have been sent. */
export const setMailer = (fn: Sender | null) => {
  override = fn;
};

const from = (smtp: SmtpSettings | null) => process.env.EMAIL_FROM?.trim() || (smtp ? `Oplex <${smtp.user}>` : "Oplex <onboarding@resend.dev>");

export async function sendEmail(mail: Mail): Promise<void> {
  try {
    await deliver(mail);
  } catch (e) {
    logError({ source: "EMAIL", message: `sending an e-mail failed: ${(e as Error)?.message ?? e}`, error: e, detail: { smtp: smtpSettings() !== null, resend: Boolean(process.env.RESEND_API_KEY?.trim()) } });
    throw e;
  }
}

async function deliver(mail: Mail): Promise<void> {
  if (override) return override(mail);
  const key = process.env.RESEND_API_KEY?.trim();
  const smtp = smtpSettings();
  if (process.env.EMAIL_LOG_ONLY !== "1" && !key && smtp) {
    const transport = nodemailer.createTransport({ host: smtp.host, port: smtp.port, secure: smtp.secure, auth: { user: smtp.user, pass: smtp.pass }, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 });
    await transport.sendMail({ from: from(smtp), to: mail.to, subject: mail.subject, html: mail.html, text: mail.text });
    return;
  }
  if (!key || process.env.EMAIL_LOG_ONLY === "1") {
    if (!key && process.env.EMAIL_LOG_ONLY !== "1" && process.env.NODE_ENV === "production") throw new Error("No email provider is set (RESEND_API_KEY or SMTP_USER + SMTP_PASS): email can't be sent");
    console.log(`\n[email → ${mail.to}] ${mail.subject}\n${mail.text}\n`);
    return;
  }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: from(null), to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`email provider answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export type CodeKind = "email-verification" | "forget-password" | "sign-in" | "change-email";
const TITLE: Record<CodeKind, { ar: string; en: string }> = {
  "email-verification": { ar: "رمز تأكيد بريدك", en: "Your Oplex verification code" },
  "forget-password": { ar: "رمز استرجاع كلمة السر", en: "Your Oplex password reset code" },
  "sign-in": { ar: "رمز تسجيل الدخول", en: "Your Oplex sign-in code" },
  "change-email": { ar: "رمز تغيير البريد", en: "Your Oplex email change code" },
};
const WHY: Record<CodeKind, { ar: string; en: string }> = {
  "email-verification": { ar: "استخدم هالرمز لتأكيد بريدك وتفعيل حسابك.", en: "Use this code to confirm your email and activate your account." },
  "forget-password": { ar: "استخدم هالرمز لتختار كلمة سر جديدة.", en: "Use this code to choose a new password." },
  "sign-in": { ar: "استخدم هالرمز لتسجيل الدخول.", en: "Use this code to sign in." },
  "change-email": { ar: "استخدم هالرمز لتأكيد البريد الجديد.", en: "Use this code to confirm your new email." },
};

/** The email that carries a one-time code. Arabic first, English under it (we don't know the reader's language here). */
export function codeEmail(to: string, otp: string, kind: CodeKind, minutes: number): Mail {
  const t = TITLE[kind];
  const w = WHY[kind];
  const subject = `${t.ar} · ${otp}`;
  const text = `${t.ar}\n\n${otp}\n\n${w.ar} الرمز صالح ${minutes} دقايق. إذا ما طلبته إنت، تجاهل هالرسالة.\n\n— — —\n${t.en}\n\n${otp}\n\n${w.en} The code is valid for ${minutes} minutes. If you didn't ask for it, ignore this email.\n\nOplex`;
  const html = `<!doctype html><html lang="ar" dir="rtl"><body style="margin:0;background:#09090a;font-family:Segoe UI,Tahoma,Arial,sans-serif;color:#ecebe6">
<div style="max-width:460px;margin:0 auto;padding:36px 24px">
  <p style="margin:0 0 28px;font-size:13px;letter-spacing:.35em;color:#5b7cff">OPLEX</p>
  <h1 style="margin:0 0 8px;font-size:22px;font-weight:300">${esc(t.ar)}</h1>
  <p style="margin:0 0 24px;font-size:14px;line-height:1.7;color:#a7a69f">${esc(w.ar)}</p>
  <p dir="ltr" style="margin:0 0 24px;padding:18px 0;text-align:center;font-size:34px;letter-spacing:.4em;font-weight:500;background:#141417;border:1px solid #26262b;border-radius:14px;color:#fff">${esc(otp)}</p>
  <p style="margin:0 0 28px;font-size:12.5px;line-height:1.7;color:#86857f">الرمز صالح ${minutes} دقايق. إذا ما طلبته إنت، تجاهل هالرسالة.</p>
  <hr style="border:0;border-top:1px solid #26262b;margin:0 0 20px">
  <div dir="ltr" style="text-align:left;font-size:13px;line-height:1.7;color:#86857f"><b style="color:#a7a69f">${esc(t.en)}</b><br>${esc(w.en)} Valid for ${minutes} minutes. If you didn't ask for it, ignore this email.</div>
</div></body></html>`;
  return { to, subject, html, text };
}
