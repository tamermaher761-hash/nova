import "server-only";
import { db } from "@/server/db/client";
import { PLANS } from "@/server/billing/plans";
import { getSettings } from "./settings";

const DAY = 86_400_000;
export const PAGE_SIZE = 25;

export type UserFilter = "all" | "pro" | "free" | "packs" | "suspended" | "new";
export type UserRow = {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  plan: "FREE" | "PRO";
  proUntil: string | null;
  packCredits: number;
  suspended: boolean;
  messages30d: number;
  lastSeen: string | null;
};

function where(q: string, filter: UserFilter, now: Date) {
  const text = q.trim();
  const and: object[] = [];
  if (text) and.push({ OR: [{ email: { contains: text, mode: "insensitive" } }, { name: { contains: text, mode: "insensitive" } }, { id: text }] });
  if (filter === "pro") and.push({ billing: { is: { proUntil: { gt: now } } } });
  if (filter === "free") and.push({ NOT: { billing: { is: { proUntil: { gt: now } } } } });
  if (filter === "packs") and.push({ billing: { is: { packCredits: { gt: 0 } } } });
  if (filter === "suspended") and.push({ suspendedAt: { not: null } });
  if (filter === "new") and.push({ createdAt: { gte: new Date(now.getTime() - 7 * DAY) } });
  return and.length ? { AND: and } : {};
}

export async function listUsers(o: { q?: string; filter?: UserFilter; page?: number; now?: Date }) {
  const now = o.now ?? new Date();
  const w = where(o.q ?? "", o.filter ?? "all", now);
  const page = Math.max(1, Math.floor(o.page ?? 1));
  const [total, users] = await Promise.all([
    db.user.count({ where: w }),
    db.user.findMany({ where: w, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { billing: { select: { proUntil: true, packCredits: true } } } }),
  ]);
  const ids = users.map((u) => u.id);
  const [usage, seen] = await Promise.all([
    db.llmUsage.groupBy({ by: ["userId"], where: { userId: { in: ids }, createdAt: { gte: new Date(now.getTime() - 30 * DAY) }, kind: { in: ["chat"] } }, _count: { _all: true } }),
    db.session.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _max: { updatedAt: true } }),
  ]);
  const msgs = new Map(usage.map((u) => [u.userId, u._count._all]));
  const last = new Map(seen.map((s) => [s.userId, s._max.updatedAt]));
  const rows: UserRow[] = users.map((u) => {
    const pro = Boolean(u.billing?.proUntil && u.billing.proUntil > now);
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      createdAt: u.createdAt.toISOString(),
      plan: pro ? "PRO" : "FREE",
      proUntil: pro ? u.billing!.proUntil!.toISOString() : null,
      packCredits: u.billing?.packCredits ?? 0,
      suspended: Boolean(u.suspendedAt),
      messages30d: msgs.get(u.id) ?? 0,
      lastSeen: last.get(u.id)?.toISOString() ?? null,
    };
  });
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

export async function userDetail(id: string, now = new Date()) {
  const user = await db.user.findUnique({ where: { id }, include: { billing: true } });
  if (!user) return null;
  const since30 = new Date(now.getTime() - 30 * DAY);
  const [conversations, messages, tasks, memories, goals, sessions, requests, events, usage, recent, lastUsage, set] = await Promise.all([
    db.conversation.count({ where: { userId: id } }),
    db.message.count({ where: { userId: id } }),
    db.task.count({ where: { userId: id } }),
    db.memory.count({ where: { userId: id } }),
    db.goal.count({ where: { userId: id } }),
    db.session.findMany({ where: { userId: id }, orderBy: { updatedAt: "desc" }, take: 5, select: { id: true, ipAddress: true, userAgent: true, updatedAt: true, expiresAt: true } }),
    db.paymentRequest.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 10 }),
    db.billingEvent.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 10 }),
    db.llmUsage.aggregate({ where: { userId: id, createdAt: { gte: since30 } }, _sum: { inputTokens: true, outputTokens: true, totalTokens: true }, _count: { _all: true } }),
    db.creditUsage.findMany({ where: { userId: id }, orderBy: { day: "desc" }, take: 7 }),
    db.llmUsage.findFirst({ where: { userId: id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    getSettings(),
  ]);
  const pro = Boolean(user.billing?.proUntil && user.billing.proUntil > now);
  return {
    user: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt.toISOString(), verified: user.emailVerified, suspendedAt: user.suspendedAt?.toISOString() ?? null, suspendedReason: user.suspendedReason },
    plan: pro ? ("PRO" as const) : ("FREE" as const),
    proUntil: pro ? user.billing!.proUntil!.toISOString() : null,
    packCredits: user.billing?.packCredits ?? 0,
    dailyLimit: pro ? set.proDailyCredits : set.freeDailyCredits,
    counts: { conversations, messages, tasks, memories, goals },
    tokens30d: { input: usage._sum.inputTokens ?? 0, output: usage._sum.outputTokens ?? 0, total: usage._sum.totalTokens ?? 0, requests: usage._count._all },
    lastActive: lastUsage?.createdAt.toISOString() ?? null,
    sessions: sessions.map((s) => ({ id: s.id, ip: s.ipAddress, agent: s.userAgent, at: s.updatedAt.toISOString(), live: s.expiresAt > now })),
    requests: requests.map((r) => ({ id: r.id, kind: r.kind, amountUsd: r.amountUsd, status: r.status, method: r.method, reference: r.reference, at: r.createdAt.toISOString() })),
    events: events.map((e) => ({ id: e.id, kind: e.kind, amountUsd: e.amountUsd, credits: e.credits, days: e.days, source: e.source, at: e.createdAt.toISOString() })),
    days: recent.map((d) => ({ day: d.day, used: d.used })),
    freeDaily: PLANS.FREE.dailyCredits,
  };
}
export type UserDetail = NonNullable<Awaited<ReturnType<typeof userDetail>>>;

export async function listRequests(status: "PENDING" | "APPROVED" | "REJECTED" | "ALL", page = 1) {
  const w = status === "ALL" ? {} : { status };
  const [total, rows] = await Promise.all([
    db.paymentRequest.count({ where: w }),
    db.paymentRequest.findMany({ where: w, orderBy: { createdAt: status === "PENDING" ? "asc" : "desc" }, skip: (Math.max(1, page) - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { user: { select: { id: true, email: true, name: true } } } }),
  ]);
  return {
    total,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    rows: rows.map((r) => ({ id: r.id, receiptId: r.receiptId, kind: r.kind, amountUsd: r.amountUsd, status: r.status, method: r.method, reference: r.reference, note: r.note, at: r.createdAt.toISOString(), decidedAt: r.decidedAt?.toISOString() ?? null, decidedBy: r.decidedBy, userId: r.user.id, email: r.user.email, name: r.user.name })),
  };
}

export async function recentAudit(take = 60) {
  const rows = await db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take });
  return rows.map((r) => ({ id: r.id, actor: r.actor, action: r.action, target: r.target, detail: r.detail, at: r.createdAt.toISOString() }));
}

/** How the system is doing, without ever exposing a secret: only whether a key is set. */
export async function systemStatus(now = new Date()) {
  const t0 = Date.now();
  const since = new Date(now.getTime() - 3600_000);
  const [users, conversations, messages, memories, tasks, uploadsApprox, lastHour, errors] = await Promise.all([
    db.user.count(),
    db.conversation.count(),
    db.message.count(),
    db.memory.count(),
    db.task.count(),
    db.llmUsage.count(),
    db.llmUsage.aggregate({ where: { createdAt: { gte: since } }, _count: { _all: true }, _avg: { latencyMs: true }, _sum: { totalTokens: true } }),
    db.llmUsage.count({ where: { createdAt: { gte: since }, kind: "chat_retry" } }),
  ]);
  const latency = Date.now() - t0;
  return {
    dbLatencyMs: latency,
    counts: { users, conversations, messages, memories, tasks, llmRequests: uploadsApprox },
    lastHour: { requests: lastHour._count._all, avgLatencyMs: Math.round(lastHour._avg.latencyMs ?? 0), tokens: lastHour._sum.totalTokens ?? 0, retries: errors },
    config: [
      { name: "AI_API_KEY", ok: Boolean(process.env.AI_API_KEY) },
      { name: "BETTER_AUTH_SECRET", ok: Boolean(process.env.BETTER_AUTH_SECRET) },
      { name: "ADMIN_EMAILS", ok: Boolean(process.env.ADMIN_EMAILS) },
      { name: "PAYMENT_URL", ok: Boolean(process.env.PAYMENT_URL) },
      { name: "PAYMENT_CONTACT", ok: Boolean(process.env.PAYMENT_CONTACT) },
      { name: "VAPID (push)", ok: Boolean(process.env.VAPID_PRIVATE_KEY) },
      { name: "CRON_SECRET", ok: Boolean(process.env.CRON_SECRET) },
    ],
    node: process.version,
    uptimeMin: Math.round(process.uptime() / 60),
  };
}
