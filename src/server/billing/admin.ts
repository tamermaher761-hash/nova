import "server-only";
import { db } from "@/server/db/client";
import { env } from "@/lib/env";
import { CATALOG, PLANS, type RequestKind } from "./plans";

const DAY = 86_400_000;
const cost = (input: number, output: number) => (input / 1e6) * env.COST_IN_PER_MTOK + (output / 1e6) * env.COST_OUT_PER_MTOK;
const round2 = (n: number) => Math.round(n * 100) / 100;

export type AdminOverview = {
  users: number;
  newUsers7d: number;
  proActive: number;
  mrrUsd: number;
  revenue30d: number;
  revenueTotal: number;
  aiCost30d: number;
  marginUsd: number;
  /** AI cost of people who never paid — what the free tier costs you. */
  freeCost30d: number;
  days: { date: string; revenue: number; cost: number }[];
  pending: { id: string; receiptId: string | null; email: string; name: string; kind: string; label: string; amountUsd: number; method: string | null; reference: string | null; note: string | null; createdAt: string }[];
  people: { id: string; email: string; plan: "FREE" | "PRO"; proUntil: string | null; packCredits: number; messages30d: number; tokens30d: number; cost30d: number; paidUsd: number; joined: string }[];
};

export async function adminOverview(now = new Date()): Promise<AdminOverview> {
  const since30 = new Date(now.getTime() - 30 * DAY);
  const since14 = new Date(now.getTime() - 14 * DAY);
  const since7 = new Date(now.getTime() - 7 * DAY);

  const [users, newUsers7d, proActive, rev30, revAll, usage30, usageDays, events14, pending, billings, paid] = await Promise.all([
    db.user.count(),
    db.user.count({ where: { createdAt: { gte: since7 } } }),
    db.billing.count({ where: { proUntil: { gt: now } } }),
    db.billingEvent.aggregate({ _sum: { amountUsd: true }, where: { createdAt: { gte: since30 } } }),
    db.billingEvent.aggregate({ _sum: { amountUsd: true } }),
    db.llmUsage.groupBy({ by: ["userId"], where: { createdAt: { gte: since30 } }, _sum: { inputTokens: true, outputTokens: true }, _count: { _all: true } }),
    db.llmUsage.findMany({ where: { createdAt: { gte: since14 } }, select: { createdAt: true, inputTokens: true, outputTokens: true } }),
    db.billingEvent.findMany({ where: { createdAt: { gte: since14 } }, select: { createdAt: true, amountUsd: true } }),
    db.paymentRequest.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, include: { user: { select: { email: true, name: true } } }, take: 50 }),
    db.billing.findMany({ select: { userId: true, proUntil: true, packCredits: true } }),
    db.billingEvent.groupBy({ by: ["userId"], _sum: { amountUsd: true } }),
  ]);

  const billing = new Map(billings.map((b) => [b.userId, b]));
  const paidBy = new Map(paid.map((p) => [p.userId, p._sum.amountUsd ?? 0]));
  const aiCost30d = usage30.reduce((n, u) => n + cost(u._sum.inputTokens ?? 0, u._sum.outputTokens ?? 0), 0);
  const freeCost30d = usage30.filter((u) => !paidBy.get(u.userId)).reduce((n, u) => n + cost(u._sum.inputTokens ?? 0, u._sum.outputTokens ?? 0), 0);
  const revenue30d = rev30._sum.amountUsd ?? 0;

  const dayKey = (d: Date) => d.toISOString().slice(0, 10);
  const days = Array.from({ length: 14 }, (_, i) => dayKey(new Date(now.getTime() - (13 - i) * DAY))).map((date) => ({ date, revenue: 0, cost: 0 }));
  const byDate = new Map(days.map((d) => [d.date, d]));
  for (const u of usageDays) {
    const d = byDate.get(dayKey(u.createdAt));
    if (d) d.cost += cost(u.inputTokens, u.outputTokens);
  }
  for (const e of events14) {
    const d = byDate.get(dayKey(e.createdAt));
    if (d) d.revenue += e.amountUsd;
  }

  const top = [...usage30].sort((a, b) => (b._sum.inputTokens ?? 0) + (b._sum.outputTokens ?? 0) - ((a._sum.inputTokens ?? 0) + (a._sum.outputTokens ?? 0))).slice(0, 40);
  const people = await db.user.findMany({ where: { id: { in: top.map((t) => t.userId) } }, select: { id: true, email: true, createdAt: true } });
  const pById = new Map(people.map((p) => [p.id, p]));

  return {
    users,
    newUsers7d,
    proActive,
    mrrUsd: round2(proActive * PLANS.PRO.priceUsd),
    revenue30d: round2(revenue30d),
    revenueTotal: round2(revAll._sum.amountUsd ?? 0),
    aiCost30d: round2(aiCost30d),
    marginUsd: round2(revenue30d - aiCost30d),
    freeCost30d: round2(freeCost30d),
    days: days.map((d) => ({ date: d.date, revenue: round2(d.revenue), cost: round2(d.cost) })),
    pending: pending.map((r) => ({
      id: r.id,
      receiptId: r.receiptId,
      email: r.user.email,
      name: r.user.name,
      kind: r.kind,
      label: CATALOG[r.kind as RequestKind]?.label ?? r.kind,
      amountUsd: r.amountUsd,
      method: r.method,
      reference: r.reference,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
    })),
    people: top.flatMap((t) => {
      const u = pById.get(t.userId);
      if (!u) return [];
      const b = billing.get(t.userId);
      const tokens = (t._sum.inputTokens ?? 0) + (t._sum.outputTokens ?? 0);
      return [
        {
          id: u.id,
          email: u.email,
          plan: (b?.proUntil && b.proUntil > now ? "PRO" : "FREE") as "FREE" | "PRO",
          proUntil: b?.proUntil && b.proUntil > now ? b.proUntil.toISOString() : null,
          packCredits: b?.packCredits ?? 0,
          messages30d: t._count._all,
          tokens30d: tokens,
          cost30d: round2(cost(t._sum.inputTokens ?? 0, t._sum.outputTokens ?? 0)),
          paidUsd: round2(paidBy.get(t.userId) ?? 0),
          joined: u.createdAt.toISOString(),
        },
      ];
    }),
  };
}

/** Give Pro days or credits to someone by email (a gift, a prize, a fix) — recorded at 0 revenue unless an amount is given. */
export async function findUserByEmail(email: string) {
  return db.user.findUnique({ where: { email: email.trim().toLowerCase() }, select: { id: true, email: true } });
}
