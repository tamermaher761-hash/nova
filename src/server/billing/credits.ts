import "server-only";
import { DateTime } from "luxon";
import { db } from "@/server/db/client";
import { getSettings, type RuntimeSettings } from "@/server/admin/settings";
import { env } from "@/lib/env";
import { CATALOG, PLANS, type PlanId, type RequestKind } from "./plans";

export type BillingStatus = {
  plan: PlanId;
  planName: string;
  proUntil: string | null;
  dailyLimit: number;
  usedToday: number;
  dailyLeft: number;
  packCredits: number;
  /** What can still be spent right now (the rest of this window's allowance + bought credits). */
  totalLeft: number;
  /** When the allowance comes back (the next window starts: every CREDIT_WINDOW_HOURS hours, from local midnight). */
  resetsAt: string;
  maxPhotos: number;
  activity: boolean;
  /** Pro just began and the person has not seen the welcome intro yet. */
  proIntro: boolean;
  /** Pro has ended (ran out, or an admin took it away) and the person has not seen the goodbye yet. */
  proEnded: boolean;
};
export type Charge = { day: string; daily: number; pack: number };

/**
 * The allowance is per WINDOW (default 4 hours, counted from local midnight: 00–04, 04–08, …), not per day. A window is stored as
 * «YYYY-MM-DD#n» in the same `day` column, so a new window simply starts with a fresh row.
 */
export const windowOf = (tz: string, now: Date) => {
  const t = DateTime.fromJSDate(now, { zone: tz });
  return `${t.toISODate()}#${Math.floor(t.hour / env.CREDIT_WINDOW_HOURS)}`;
};
const nextReset = (tz: string, now: Date) => {
  const t = DateTime.fromJSDate(now, { zone: tz });
  return t.startOf("day").plus({ hours: (Math.floor(t.hour / env.CREDIT_WINDOW_HOURS) + 1) * env.CREDIT_WINDOW_HOURS }).toUTC().toISO()!;
};
const planAt = (proUntil: Date | null, now: Date): PlanId => (proUntil && proUntil.getTime() > now.getTime() ? "PRO" : "FREE");

function statusOf(billing: { proUntil: Date | null; proSince?: Date | null; proIntroAt?: Date | null; proOutroAt?: Date | null; packCredits: number }, used: number, tz: string, now: Date, set: RuntimeSettings): BillingStatus {
  const plan = planAt(billing.proUntil, now);
  const p = { ...PLANS[plan], dailyCredits: plan === "PRO" ? set.proDailyCredits : set.freeDailyCredits, maxPhotos: plan === "PRO" ? set.proMaxPhotos : set.freeMaxPhotos };
  const dailyLeft = Math.max(0, p.dailyCredits - used);
  return {
    plan,
    planName: p.name,
    proUntil: plan === "PRO" ? billing.proUntil!.toISOString() : null,
    dailyLimit: p.dailyCredits,
    usedToday: used,
    dailyLeft,
    packCredits: billing.packCredits,
    totalLeft: dailyLeft + billing.packCredits,
    resetsAt: nextReset(tz, now),
    maxPhotos: p.maxPhotos,
    activity: p.activity,
    proIntro: plan === "PRO" && Boolean(billing.proSince) && (!billing.proIntroAt || billing.proIntroAt < billing.proSince!),
    // They had Pro (a start is on record, or an end date from before starts were kept) and now they don't; the goodbye shows once per period.
    proEnded: plan === "FREE" && Boolean(billing.proSince ?? billing.proUntil) && (!billing.proOutroAt || billing.proOutroAt < (billing.proSince ?? billing.proUntil)!),
  };
}

// Read first: the status endpoint runs on every page and every message, and a write there locks SQLite for nothing.
const ensureBilling = async (userId: string) => (await db.billing.findUnique({ where: { userId } })) ?? db.billing.upsert({ where: { userId }, update: {}, create: { userId } });

export async function billingStatus(userId: string, tz: string, now = new Date()): Promise<BillingStatus> {
  const [billing, usage, set] = await Promise.all([ensureBilling(userId), db.creditUsage.findUnique({ where: { userId_day: { userId, day: windowOf(tz, now) } } }), getSettings()]);
  return statusOf(billing, usage?.used ?? 0, tz, now, set);
}

/**
 * Spend credits for one message: today's allowance first, then bought credits. All or nothing — a message that doesn't fit charges
 * nothing and says why.
 */
export async function consumeCredits(userId: string, tz: string, cost: number, now = new Date()): Promise<{ ok: true; charge: Charge; status: BillingStatus } | { ok: false; status: BillingStatus }> {
  const day = windowOf(tz, now);
  const set = await getSettings();
  return db.$transaction(async (tx) => {
    const billing = await tx.billing.upsert({ where: { userId }, update: {}, create: { userId } });
    const usage = await tx.creditUsage.upsert({ where: { userId_day: { userId, day } }, update: {}, create: { userId, day } });
    const before = statusOf(billing, usage.used, tz, now, set);
    if (cost > before.totalLeft) return { ok: false as const, status: before };
    const daily = Math.min(cost, before.dailyLeft);
    const pack = cost - daily;
    const u = await tx.creditUsage.update({ where: { id: usage.id }, data: { used: usage.used + daily } });
    const b = pack ? await tx.billing.update({ where: { userId }, data: { packCredits: billing.packCredits - pack } }) : billing;
    return { ok: true as const, charge: { day, daily, pack }, status: statusOf(b, u.used, tz, now, set) };
  });
}

/** The message failed before it was answered: give the credits back. */
export async function refundCredits(userId: string, charge: Charge) {
  await db.$transaction(async (tx) => {
    if (charge.daily) {
      const u = await tx.creditUsage.findUnique({ where: { userId_day: { userId, day: charge.day } } });
      if (u) await tx.creditUsage.update({ where: { id: u.id }, data: { used: Math.max(0, u.used - charge.daily) } });
    }
    if (charge.pack) await tx.billing.update({ where: { userId }, data: { packCredits: { increment: charge.pack } } });
  });
}

/** Pro for `days` more days (from today, or from the end of the current Pro). */
export async function grantPro(userId: string, days: number, o: { source: string; amountUsd?: number; now?: Date }) {
  const now = o.now ?? new Date();
  const b = await ensureBilling(userId);
  const from = b.proUntil && b.proUntil > now ? b.proUntil : now;
  const proUntil = new Date(from.getTime() + days * 86_400_000);
  await db.$transaction([
    // A new Pro period (not a renewal of a running one) is what earns the welcome intro.
    db.billing.update({ where: { userId }, data: { proUntil, ...(from === now ? { proSince: now } : {}) } }),
    db.billingEvent.create({ data: { userId, kind: o.amountUsd ? "pro_month" : "gift", amountUsd: o.amountUsd ?? 0, days, source: o.source } }),
  ]);
  return proUntil;
}

/** The welcome intro was shown. */
export async function markProIntroSeen(userId: string, now = new Date()) {
  await db.billing.upsert({ where: { userId }, update: { proIntroAt: now }, create: { userId, proIntroAt: now } });
}

/** The goodbye was shown. */
export async function markProOutroSeen(userId: string, now = new Date()) {
  await db.billing.upsert({ where: { userId }, update: { proOutroAt: now }, create: { userId, proOutroAt: now } });
}

export async function addCredits(userId: string, credits: number, o: { source: string; amountUsd?: number }) {
  await ensureBilling(userId);
  await db.$transaction([
    db.billing.update({ where: { userId }, data: { packCredits: { increment: credits } } }),
    db.billingEvent.create({ data: { userId, kind: o.amountUsd ? "pack" : "gift", amountUsd: o.amountUsd ?? 0, credits, source: o.source } }),
  ]);
}

// ── «I paid, please activate» ───────────────────────────────────────────────────────────────────────────────────────────
export async function createPaymentRequest(userId: string, kind: RequestKind, o: { method?: string; reference?: string; note?: string; receiptId?: string }) {
  const pending = await db.paymentRequest.count({ where: { userId, status: "PENDING" } });
  if (pending >= 3) return { ok: false as const, reason: "too_many_pending" };
  const r = await db.paymentRequest.create({
    data: { userId, kind, amountUsd: CATALOG[kind].amountUsd, method: o.method?.slice(0, 40) || null, reference: o.reference?.slice(0, 80) || null, note: o.note?.slice(0, 300) || null, receiptId: o.receiptId || null },
  });
  return { ok: true as const, id: r.id };
}

/** The owner checked the transfer: activate what was paid for (or turn the request down). */
export async function decidePaymentRequest(id: string, approve: boolean, by: string) {
  const r = await db.paymentRequest.findUnique({ where: { id } });
  if (!r || r.status !== "PENDING") return { ok: false as const, reason: "not_pending" };
  // Claim it first: a double click (or two admins) must activate once. Only the call that flips PENDING→decided goes on.
  const claimed = await db.paymentRequest.updateMany({ where: { id, status: "PENDING" }, data: { status: approve ? "APPROVED" : "REJECTED", decidedAt: new Date(), decidedBy: by } });
  if (claimed.count !== 1) return { ok: false as const, reason: "not_pending" };
  const item = CATALOG[r.kind as RequestKind];
  if (approve && item) {
    try {
      if (item.days) await grantPro(r.userId, item.days, { source: "manual", amountUsd: r.amountUsd });
      if (item.credits) await addCredits(r.userId, item.credits, { source: "manual", amountUsd: r.amountUsd });
    } catch (e) {
      await db.paymentRequest.update({ where: { id }, data: { status: "PENDING", decidedAt: null, decidedBy: null } }); // nothing was activated: let it be tried again
      throw e;
    }
  }
  return { ok: true as const };
}
