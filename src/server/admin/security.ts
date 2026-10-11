import "server-only";
import { db } from "@/server/db/client";

/** What the admin's security page shows: the last day at a glance, the blocked addresses, and the most recent things the shield stopped. */
export async function securityOverview() {
  const since = new Date(Date.now() - 24 * 3600_000);
  const [grouped, blocked, events, topIps] = await Promise.all([
    db.securityEvent.groupBy({ by: ["kind"], where: { createdAt: { gt: since } }, _count: { _all: true } }),
    db.blockedIp.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
    db.securityEvent.findMany({ orderBy: { createdAt: "desc" }, take: 60 }),
    db.securityEvent.groupBy({ by: ["ip"], where: { createdAt: { gt: since }, ip: { not: null } }, _count: { _all: true }, orderBy: { _count: { ip: "desc" } }, take: 5 }),
  ]);
  const count = (...kinds: string[]) => grouped.filter((g) => kinds.includes(g.kind)).reduce((n, g) => n + g._count._all, 0);
  const now = Date.now();
  return {
    day: { total: count(...grouped.map((g) => g.kind)), failedLogins: count("login_failed", "login_locked"), limited: count("rate_limited", "blocked", "signup_flood"), badLinks: count("bad_link", "link_blocked"), autoBans: count("auto_ban") },
    blocked: blocked.map((b) => ({ ip: b.ip, reason: b.reason, auto: b.auto, until: b.until?.toISOString() ?? null, active: !b.until || b.until.getTime() > now, at: b.createdAt.toISOString() })),
    events: events.map((e) => ({ id: e.id, kind: e.kind, ip: e.ip, detail: e.detail, at: e.createdAt.toISOString() })),
    topIps: topIps.flatMap((t) => (t.ip ? [{ ip: t.ip, n: t._count._all }] : [])),
  };
}
