import { NextResponse, type NextRequest } from "next/server";
import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/server/auth/auth";
import { clientIp, isUnblockable } from "@/server/security/ip";
import { guard, isBlocked, peekThrottle, recordEvent, resetThrottle, throttle } from "@/server/security/shield";

// All Better Auth endpoints: /api/auth/sign-up/email, /sign-in/email, /sign-out, /get-session, …
const handlers = toNextJsHandler(auth);
export const GET = handlers.GET;

/** The other endpoints that send mail, check a code, or change a credential: counted per address in the database. */
const SENSITIVE: Record<string, { name: string; limit: number; windowMs: number; perEmail?: boolean }> = {
  "/email-otp/send-verification-otp": { name: "otp-send", limit: 8, windowMs: 10 * 60_000, perEmail: true },
  "/email-otp/request-password-reset": { name: "otp-send", limit: 8, windowMs: 10 * 60_000, perEmail: true },
  "/forget-password/email-otp": { name: "otp-send", limit: 8, windowMs: 10 * 60_000, perEmail: true },
  "/email-otp/verify-email": { name: "otp-check", limit: 20, windowMs: 10 * 60_000 },
  "/email-otp/check-verification-otp": { name: "otp-check", limit: 20, windowMs: 10 * 60_000 },
  "/email-otp/reset-password": { name: "otp-check", limit: 20, windowMs: 10 * 60_000 },
  "/two-factor/verify-totp": { name: "2fa-check", limit: 20, windowMs: 10 * 60_000 },
  "/two-factor/verify-backup-code": { name: "2fa-check", limit: 20, windowMs: 10 * 60_000 },
  "/two-factor/verify-otp": { name: "2fa-check", limit: 20, windowMs: 10 * 60_000 },
  "/change-password": { name: "pwd", limit: 10, windowMs: 10 * 60_000 },
};

const FAIL_WINDOW = 15 * 60_000;
const FAIL_LIMIT = 8; // wrong passwords for ONE account before it is locked for the rest of the window (whoever is guessing, from wherever)

/** Sign-in and sign-up get the shield first: a blocked address is refused, floods are cut, and one account can't be guessed at forever. */
export async function POST(req: NextRequest) {
  const path = req.nextUrl.pathname.replace(/^\/api\/auth/, "");
  const signIn = path === "/sign-in/email";
  const signUp = path === "/sign-up/email";
  if (!signIn && !signUp) {
    const limit = SENSITIVE[path];
    if (!limit) return handlers.POST(req);
    const blocked = await guard(req, { name: `auth:${limit.name}`, limit: limit.limit, windowMs: limit.windowMs });
    if (blocked) return blocked;
    if (limit.perEmail) {
      // codes cost money and can be used to spam someone: at most 3 per address per 10 minutes, whoever asks
      const to = String(((await req.clone().json().catch(() => null)) as { email?: unknown } | null)?.email ?? "").trim().toLowerCase().slice(0, 200);
      if (to && !(await throttle(`otp-send:${to}`, 3, 10 * 60_000)).ok) {
        await recordEvent("rate_limited", { ip: clientIp(req.headers), detail: `otp-send ${to}` });
        return NextResponse.json({ error: "TOO_MANY_ATTEMPTS", message: "Too many codes requested" }, { status: 429, headers: { "Retry-After": "600" } });
      }
    }
    return handlers.POST(req);
  }

  const ip = clientIp(req.headers);
  const blocked = await guard(req, signIn ? { name: "sign-in", limit: 20, windowMs: 10 * 60_000 } : { name: "sign-up", limit: 6, windowMs: 60 * 60_000 });
  if (blocked) {
    if (signUp && blocked.status === 429) await recordEvent("signup_flood", { ip });
    return blocked;
  }
  if (isUnblockable(ip) ? false : await isBlocked(ip)) return NextResponse.json({ error: "BLOCKED" }, { status: 403 });

  let email = "";
  if (signIn) {
    email = String(((await req.clone().json().catch(() => null)) as { email?: unknown } | null)?.email ?? "").trim().toLowerCase().slice(0, 200);
    if (email && (await peekThrottle(`login-fail:${email}`, FAIL_WINDOW)) >= FAIL_LIMIT) {
      await recordEvent("login_locked", { ip, detail: email });
      return NextResponse.json({ error: "TOO_MANY_ATTEMPTS", message: "محاولات كثيرة غلط. جرّب بعد شوي." }, { status: 429, headers: { "Retry-After": String(FAIL_WINDOW / 1000) } });
    }
  }

  const res = await handlers.POST(req);
  if (signIn && email) {
    if (res.status === 400 || res.status === 401) {
      await throttle(`login-fail:${email}`, FAIL_LIMIT, FAIL_WINDOW);
      await recordEvent("login_failed", { ip, detail: email });
    } else await resetThrottle(`login-fail:${email}`);
  }
  return res;
}
