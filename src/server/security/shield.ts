import "server-only";
import { NextResponse } from "next/server";
import { db } from "@/server/db/client";
import { clientIp, isUnblockable } from "./ip";
import { logError } from "@/server/admin/errors";

/**
 * The shield. Three small pieces that work together:
 *  • throttle(): «at most N of this per window» counted in the DATABASE, so it holds on a serverless host where every request may land
 *    on a different instance (the in-memory limiter in rate-limit.ts can't promise that);
 *  • events: everything the shield stops is written down (the admin's security page reads it);
 *  • blocked addresses: set by hand, or automatically when one address keeps hitting the limits.
 * Everything here FAILS OPEN: if the database hiccups, people are let through rather than locked out of their own app.
 */
export type ShieldEventKind = "rate_limited" | "blocked" | "auto_ban" | "bad_origin" | "login_failed" | "login_locked" | "signup_flood" | "bad_link" | "link_blocked" | "upload_rejected";

const AUTO_BAN_AFTER = 40; // events from one address within the window below
const AUTO_BAN_WINDOW_MS = 10 * 60_000;
const AUTO_BAN_FOR_MS = 60 * 60_000;
/** Events that count towards an automatic ban (a failed password is normal; a flood of them is not — those are counted per account instead). */
const COUNTS: ShieldEventKind[] = ["rate_limited", "bad_origin", "login_locked", "signup_flood", "upload_rejected"];

export async function recordEvent(kind: ShieldEventKind, o: { ip?: string | null; userId?: string | null; detail?: string | null } = {}) {
  try {
    await db.securityEvent.create({ data: { kind, ip: o.ip ?? null, userId: o.userId ?? null, detail: o.detail?.slice(0, 300) ?? null } });
    if (o.ip && COUNTS.includes(kind) && !isUnblockable(o.ip)) {
      const recent = await db.securityEvent.count({ where: { ip: o.ip, kind: { in: COUNTS }, createdAt: { gt: new Date(Date.now() - AUTO_BAN_WINDOW_MS) } } });
      if (recent >= AUTO_BAN_AFTER && !(await isBlocked(o.ip, true))) {
        const until = new Date(Date.now() + AUTO_BAN_FOR_MS);
        await db.blockedIp.upsert({ where: { ip: o.ip }, update: { until, auto: true, reason: "كثرة المحاولات" }, create: { ip: o.ip, until, auto: true, reason: "كثرة المحاولات" } });
        blockedCache.delete(o.ip);
        await db.securityEvent.create({ data: { kind: "auto_ban", ip: o.ip, detail: `${recent} محاولة خلال ${AUTO_BAN_WINDOW_MS / 60_000} دقايق` } });
      }
    }
    if (Math.random() < 0.01) void db.securityEvent.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 30 * 86_400_000) } } }).catch(() => undefined);
  } catch (e) {
    logError({ source: "SYSTEM", level: "WARN", message: `could not write a security event: ${(e as Error)?.message ?? e}`, detail: { step: "shield" } });
  }
}

const blockedCache = new Map<string, { at: number; blocked: boolean }>();
/** Is this address blocked right now? Cached for a few seconds (it is asked on every sensitive request). */
export async function isBlocked(ip: string, fresh = false): Promise<boolean> {
  if (isUnblockable(ip)) return false;
  const hit = blockedCache.get(ip);
  if (!fresh && hit && Date.now() - hit.at < 8_000) return hit.blocked;
  try {
    const row = await db.blockedIp.findUnique({ where: { ip } });
    const blocked = Boolean(row && (!row.until || row.until > new Date()));
    blockedCache.set(ip, { at: Date.now(), blocked });
    return blocked;
  } catch {
    return false;
  }
}
export const dropBlockedCache = () => blockedCache.clear();

type Throttled = { ok: boolean; count: number; retryAfterMs: number };

/** Count one hit of `key` and say whether it is still within `limit` per `windowMs`. */
export async function throttle(key: string, limit: number, windowMs: number): Promise<Throttled> {
  try {
    const rows = await db.$queryRaw<{ count: number; age: number }[]>`
      INSERT INTO throttle (key, count, "windowStart") VALUES (${key}, 1, (now() at time zone 'UTC'))
      ON CONFLICT (key) DO UPDATE SET
        count = CASE WHEN throttle."windowStart" < (now() at time zone 'UTC') - (${windowMs} * interval '1 millisecond') THEN 1 ELSE throttle.count + 1 END,
        "windowStart" = CASE WHEN throttle."windowStart" < (now() at time zone 'UTC') - (${windowMs} * interval '1 millisecond') THEN (now() at time zone 'UTC') ELSE throttle."windowStart" END
      RETURNING count, (extract(epoch from ((now() at time zone 'UTC') - "windowStart")) * 1000)::float8 AS age`;
    const { count, age } = rows[0];
    if (Math.random() < 0.005) void db.throttle.deleteMany({ where: { windowStart: { lt: new Date(Date.now() - 2 * 86_400_000) } } }).catch(() => undefined);
    return { ok: count <= limit, count, retryAfterMs: count <= limit ? 0 : Math.max(1000, windowMs - age) };
  } catch (e) {
    logError({ source: "SYSTEM", level: "WARN", message: `rate limiting skipped (database): ${(e as Error)?.message ?? e}`, detail: { step: "throttle" } });
    return { ok: true, count: 0, retryAfterMs: 0 };
  }
}

/** How many hits `key` has in its current window, without counting one. */
export async function peekThrottle(key: string, windowMs: number): Promise<number> {
  try {
    const row = await db.throttle.findUnique({ where: { key } });
    return row && row.windowStart.getTime() > Date.now() - windowMs ? row.count : 0;
  } catch {
    return 0;
  }
}
export const resetThrottle = (key: string) => db.throttle.deleteMany({ where: { key } }).then(() => undefined, () => undefined);

const tooMany = (retryAfterMs: number) =>
  NextResponse.json({ error: "RATE_LIMITED" }, { status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } });

/**
 * The first thing a sensitive endpoint does: refuse a blocked address, then count this call against «name per address».
 * Returns the response to send back, or null when the request may go on.
 */
export async function guard(req: Request, o: { name: string; limit: number; windowMs: number; userId?: string }): Promise<NextResponse | null> {
  const ip = clientIp(req.headers);
  if (await isBlocked(ip)) {
    await recordEvent("blocked", { ip, userId: o.userId, detail: o.name });
    return NextResponse.json({ error: "BLOCKED" }, { status: 403 });
  }
  if (isUnblockable(ip)) return null;
  const t = await throttle(`${o.name}:${ip}`, o.limit, o.windowMs);
  if (t.ok) return null;
  await recordEvent("rate_limited", { ip, userId: o.userId, detail: `${o.name} (${t.count}/${o.limit})` });
  return tooMany(t.retryAfterMs);
}
