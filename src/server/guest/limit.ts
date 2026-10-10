import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

/**
 * Someone who isn't signed in gets a plain AI chat, for a few messages. The count lives in a signed cookie (a visitor can't edit it
 * to «0», only delete it) and is backed by per-IP limits in the route — together they keep a free demo from becoming a free API.
 */
export const GUEST_MESSAGE_LIMIT = 4;
export const GUEST_COOKIE = "nova_guest";
const MAX_AGE_S = 30 * 24 * 3600;

const sign = (used: number) => createHmac("sha256", env.BETTER_AUTH_SECRET).update(`guest:${used}`).digest("base64url").slice(0, 22);

/** How many guest messages this cookie header says were used (0 when absent or tampered with). */
export function readGuestUsed(cookieHeader: string | null | undefined): number {
  const raw = cookieHeader
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${GUEST_COOKIE}=`))
    ?.slice(GUEST_COOKIE.length + 1);
  if (!raw) return 0;
  const [n, sig] = raw.split(".");
  const used = Number(n);
  if (!Number.isInteger(used) || used < 0 || used > 1000 || !sig) return 0;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(used));
  return a.length === b.length && timingSafeEqual(a, b) ? used : 0;
}

/** The Set-Cookie header value for a new count. */
export const guestCookie = (used: number, secure: boolean) => `${GUEST_COOKIE}=${used}.${sign(used)}; Path=/; Max-Age=${MAX_AGE_S}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
