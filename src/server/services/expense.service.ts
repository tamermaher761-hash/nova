import "server-only";
import { z } from "zod";
import { DateTime } from "luxon";
import { Prisma } from "@/generated/prisma/client";
import type { ExpenseCategory, ExpenseKind, Source } from "@/generated/prisma/enums";
import { db } from "@/server/db/client";
import { logActivity } from "@/server/activity/log";
import { NotFoundError, ValidationError } from "@/server/errors";
import { parseBankSms, smsFingerprint as fingerprintOf, type ParsedSms } from "@/server/expenses/sms";
import { clock, type ServiceContext } from "./context";

/**
 * Money in and out. An expense can be typed in the app, said to Oplex («صرفت 5 دنانير قهوة»), or read from a bank text message the phone
 * forwards. Amounts are exact decimals (3 places: the dinar has 1000 fils); the date is the person's local day.
 */
export const EXPENSE_CATEGORIES = ["FOOD", "GROCERIES", "TRANSPORT", "FUEL", "BILLS", "RENT", "SHOPPING", "HEALTH", "EDUCATION", "ENTERTAINMENT", "TRAVEL", "TRANSFER", "SALARY", "OTHER"] as const;
export const DEFAULT_CURRENCY = "JOD";

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Input = z.object({
  amount: z.number().positive().max(1_000_000_000),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default(DEFAULT_CURRENCY),
  kind: z.enum(["EXPENSE", "INCOME"]).default("EXPENSE"),
  merchant: z.string().trim().max(80).nullish(),
  category: z.enum(EXPENSE_CATEGORIES).default("OTHER"),
  note: z.string().trim().max(200).nullish(),
  date: DATE.nullish(), // local day; today when missing
  time: z.string().regex(/^\d{2}:\d{2}$/).nullish(),
});

export type ExpenseDTO = {
  id: string;
  kind: ExpenseKind;
  amount: number;
  currency: string;
  merchant: string | null;
  category: ExpenseCategory;
  note: string | null;
  date: string; // local YYYY-MM-DD
  time: string; // local HH:mm
  source: Source;
};

type Row = { id: string; kind: ExpenseKind; amount: Prisma.Decimal; currency: string; merchant: string | null; category: ExpenseCategory; note: string | null; spentAt: Date; source: Source };
const toDTO = (r: Row, zone: string): ExpenseDTO => {
  const d = DateTime.fromJSDate(r.spentAt, { zone });
  return { id: r.id, kind: r.kind, amount: Number(r.amount), currency: r.currency, merchant: r.merchant, category: r.category, note: r.note, date: d.toFormat("yyyy-MM-dd"), time: d.toFormat("HH:mm"), source: r.source };
};

function when(ctx: ServiceContext, date?: string | null, time?: string | null): Date {
  const now = DateTime.fromJSDate(clock(ctx), { zone: ctx.timezone });
  if (!date) return now.toJSDate();
  const [h, m] = (time ?? (date === now.toFormat("yyyy-MM-dd") ? now.toFormat("HH:mm") : "12:00")).split(":").map(Number);
  const d = DateTime.fromISO(date, { zone: ctx.timezone }).set({ hour: h, minute: m });
  if (!d.isValid) throw new ValidationError("Invalid date", { date: "التاريخ مش صحيح" });
  return d.toJSDate();
}

export async function addExpense(ctx: ServiceContext, input: unknown, extra: { source?: Source; fingerprint?: string } = {}): Promise<ExpenseDTO> {
  const p = Input.safeParse(input);
  if (!p.success) throw new ValidationError("Invalid expense", { amount: "المبلغ لازم يكون رقم أكبر من صفر" });
  const v = p.data;
  const row = await db.$transaction(async (tx) => {
    const r = await tx.expense.create({
      data: {
        userId: ctx.userId,
        kind: v.kind,
        amount: new Prisma.Decimal(v.amount.toFixed(3)),
        currency: v.currency,
        merchant: v.merchant || null,
        category: v.category,
        note: v.note || null,
        spentAt: when(ctx, v.date, v.time),
        source: extra.source ?? (ctx.actor === "AI" ? "AI_CHAT" : "MANUAL"),
        fingerprint: extra.fingerprint ?? null,
      },
    });
    await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action: "expense.created", entityType: "EXPENSE", entityId: r.id, summary: `${v.kind === "INCOME" ? "دخل" : "مصروف"} ${v.amount} ${v.currency}${v.merchant ? ` — ${v.merchant}` : ""}` });
    return r;
  });
  return toDTO(row, ctx.timezone);
}

export async function updateExpense(ctx: ServiceContext, id: string, input: unknown): Promise<ExpenseDTO> {
  const p = Input.partial().safeParse(input);
  if (!p.success) throw new ValidationError("Invalid expense", { amount: "المبلغ لازم يكون رقم أكبر من صفر" });
  const v = p.data;
  const old = await db.expense.findFirst({ where: { id, userId: ctx.userId } });
  if (!old) throw new NotFoundError("Expense");
  const row = await db.expense.update({
    where: { id },
    data: {
      ...(v.amount !== undefined ? { amount: new Prisma.Decimal(v.amount.toFixed(3)) } : {}),
      ...(v.currency ? { currency: v.currency } : {}),
      ...(v.kind ? { kind: v.kind } : {}),
      ...(v.merchant !== undefined ? { merchant: v.merchant || null } : {}),
      ...(v.category ? { category: v.category } : {}),
      ...(v.note !== undefined ? { note: v.note || null } : {}),
      ...(v.date ? { spentAt: when(ctx, v.date, v.time ?? DateTime.fromJSDate(old.spentAt, { zone: ctx.timezone }).toFormat("HH:mm")) } : {}),
    },
  });
  return toDTO(row, ctx.timezone);
}

export async function deleteExpense(ctx: ServiceContext, id: string): Promise<ExpenseDTO> {
  return db.$transaction(async (tx) => {
    const r = await tx.expense.findFirst({ where: { id, userId: ctx.userId } });
    if (!r) throw new NotFoundError("Expense");
    await tx.expense.delete({ where: { id } });
    await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action: "expense.deleted", entityType: "EXPENSE", entityId: id, summary: "حذفت مصروف" });
    return toDTO(r, ctx.timezone);
  });
}

export type ExpenseQuery = { from?: string; to?: string; category?: ExpenseCategory; kind?: ExpenseKind; search?: string; limit?: number };
const dayStart = (d: string, zone: string) => DateTime.fromISO(d, { zone }).startOf("day").toJSDate();
const dayEnd = (d: string, zone: string) => DateTime.fromISO(d, { zone }).endOf("day").toJSDate();

export async function listExpenses(ctx: ServiceContext, q: ExpenseQuery = {}): Promise<ExpenseDTO[]> {
  const where: Prisma.ExpenseWhereInput = {
    userId: ctx.userId,
    ...(q.category ? { category: q.category } : {}),
    ...(q.kind ? { kind: q.kind } : {}),
    ...(q.from || q.to ? { spentAt: { ...(q.from ? { gte: dayStart(q.from, ctx.timezone) } : {}), ...(q.to ? { lte: dayEnd(q.to, ctx.timezone) } : {}) } } : {}),
    ...(q.search ? { OR: [{ merchant: { contains: q.search, mode: "insensitive" } }, { note: { contains: q.search, mode: "insensitive" } }] } : {}),
  };
  const rows = await db.expense.findMany({ where, orderBy: { spentAt: "desc" }, take: Math.min(q.limit ?? 100, 500) });
  return rows.map((r) => toDTO(r, ctx.timezone));
}

export type Summary = {
  from: string;
  to: string;
  count: number;
  /** One block per currency (most used first): people rarely mix, but a trip abroad does. */
  currencies: {
    currency: string;
    spent: number;
    income: number;
    net: number;
    byCategory: { category: ExpenseCategory; amount: number; share: number }[];
    topMerchants: { merchant: string; amount: number; times: number }[];
    biggest: { merchant: string | null; amount: number; date: string } | null;
    /** Average spent per day over the days that have passed in the range. */
    perDay: number;
  }[];
};
const round = (n: number) => Math.round(n * 1000) / 1000;

export async function summarize(ctx: ServiceContext, from: string, to: string): Promise<Summary> {
  const rows = await listExpenses(ctx, { from, to, limit: 500 });
  const today = DateTime.fromJSDate(clock(ctx), { zone: ctx.timezone }).startOf("day");
  const start = DateTime.fromISO(from, { zone: ctx.timezone });
  const end = DateTime.fromISO(to, { zone: ctx.timezone });
  const days = Math.max(1, Math.floor((Math.min(end.toMillis(), today.toMillis()) - start.toMillis()) / 86_400_000) + 1);
  const by = new Map<string, ExpenseDTO[]>();
  for (const r of rows) by.set(r.currency, [...(by.get(r.currency) ?? []), r]);
  const currencies = [...by.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([currency, list]) => {
      const out = list.filter((r) => r.kind === "EXPENSE");
      const spent = out.reduce((n, r) => n + r.amount, 0);
      const income = list.filter((r) => r.kind === "INCOME").reduce((n, r) => n + r.amount, 0);
      const cats = new Map<ExpenseCategory, number>();
      const places = new Map<string, { amount: number; times: number }>();
      for (const r of out) {
        cats.set(r.category, (cats.get(r.category) ?? 0) + r.amount);
        if (r.merchant) {
          const k = r.merchant.toLowerCase();
          const cur = places.get(k) ?? { amount: 0, times: 0 };
          places.set(k, { amount: cur.amount + r.amount, times: cur.times + 1 });
        }
      }
      const name = (k: string) => out.find((r) => r.merchant?.toLowerCase() === k)!.merchant!;
      const big = out.reduce<ExpenseDTO | null>((m, r) => (!m || r.amount > m.amount ? r : m), null);
      return {
        currency,
        spent: round(spent),
        income: round(income),
        net: round(income - spent),
        byCategory: [...cats.entries()].sort((a, b) => b[1] - a[1]).map(([category, amount]) => ({ category, amount: round(amount), share: spent ? Math.round((amount / spent) * 100) : 0 })),
        topMerchants: [...places.entries()].sort((a, b) => b[1].amount - a[1].amount).slice(0, 5).map(([k, v]) => ({ merchant: name(k), amount: round(v.amount), times: v.times })),
        biggest: big ? { merchant: big.merchant, amount: big.amount, date: big.date } : null,
        perDay: round(spent / days),
      };
    });
  return { from, to, count: rows.length, currencies };
}

/** «2026-10» → that whole month. */
export const monthRange = (month: string, zone: string) => {
  const d = DateTime.fromFormat(month, "yyyy-MM", { zone });
  if (!d.isValid) throw new ValidationError("Invalid month", { month: "الشهر مش صحيح" });
  return { from: d.startOf("month").toFormat("yyyy-MM-dd"), to: d.endOf("month").toFormat("yyyy-MM-dd") };
};

export type SmsOutcome =
  | { status: "added"; expense: ExpenseDTO }
  | { status: "duplicate" }
  | { status: "ignored"; reason: "otp" | "no_amount" | "not_transaction" };

/** One bank text message (from the phone's forwarder, or pasted). `fallback` may read what the rules couldn't (a model). */
export async function importSms(
  ctx: ServiceContext,
  text: string,
  o: { receivedAt?: Date; fallback?: (text: string) => Promise<Omit<ParsedSms, "fingerprint" | "spentAt"> & { spentAt?: Date } | null> } = {},
): Promise<SmsOutcome> {
  const clean = text.trim().slice(0, 1500);
  let r = parseBankSms(clean, { userId: ctx.userId, zone: ctx.timezone, receivedAt: o.receivedAt ?? clock(ctx) });
  if (!r.ok && r.reason !== "otp" && o.fallback) {
    const ai = await o.fallback(clean).catch(() => null);
    if (ai) r = { ok: true, ...ai, spentAt: ai.spentAt ?? o.receivedAt ?? clock(ctx), fingerprint: fingerprintOf(ctx.userId, clean) };
  }
  if (!r.ok) return { status: "ignored", reason: r.reason };
  if (await db.expense.findFirst({ where: { userId: ctx.userId, fingerprint: r.fingerprint }, select: { id: true } })) return { status: "duplicate" };
  const local = DateTime.fromJSDate(r.spentAt, { zone: ctx.timezone });
  try {
    const expense = await addExpense({ ...ctx, actor: "SYSTEM" }, { amount: r.amount, currency: r.currency, kind: r.kind, merchant: r.merchant, category: r.category, date: local.toFormat("yyyy-MM-dd"), time: local.toFormat("HH:mm") }, { source: "SMS", fingerprint: r.fingerprint });
    return { status: "added", expense };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { status: "duplicate" }; // two copies arrived at once
    throw e;
  }
}
