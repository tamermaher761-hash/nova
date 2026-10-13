import "server-only";
import { z } from "zod";
import { DateTime } from "luxon";
import { Prisma } from "@/generated/prisma/client";
import type { ExpenseCategory } from "@/generated/prisma/enums";
import { db } from "@/server/db/client";
import { ValidationError } from "@/server/errors";
import { clock, type ServiceContext } from "./context";
import { EXPENSE_CATEGORIES, DEFAULT_CURRENCY, monthRange, summarize } from "./expense.service";

/** A monthly limit: for one category, or (category = null) for everything. Spending is read from the expenses of the current month. */
const Input = z.object({
  category: z.enum(EXPENSE_CATEGORIES).nullish(),
  amount: z.number().positive().max(1_000_000_000),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default(DEFAULT_CURRENCY),
});

export type BudgetStatus = {
  id: string;
  category: ExpenseCategory | null;
  currency: string;
  limit: number;
  spent: number;
  remaining: number;
  percent: number;
  /** near = 80% or more, over = past the limit */
  state: "ok" | "near" | "over";
};

const round = (n: number) => Math.round(n * 1000) / 1000;

export async function setBudget(ctx: ServiceContext, input: unknown) {
  const p = Input.safeParse(input);
  if (!p.success) throw new ValidationError("Invalid budget", { amount: "المبلغ لازم يكون رقم أكبر من صفر" });
  const { category, amount, currency } = p.data;
  const old = await db.budget.findFirst({ where: { userId: ctx.userId, category: category ?? null, currency } });
  const data = { amount: new Prisma.Decimal(amount.toFixed(3)), currency };
  if (old) await db.budget.update({ where: { id: old.id }, data });
  else await db.budget.create({ data: { userId: ctx.userId, category: category ?? null, ...data } });
  return budgetStatus(ctx, category ?? null, currency);
}

export async function removeBudget(ctx: ServiceContext, category: ExpenseCategory | null) {
  const r = await db.budget.deleteMany({ where: { userId: ctx.userId, category } });
  return r.count;
}

/** Every budget with this month's spending against it. */
export async function listBudgets(ctx: ServiceContext): Promise<BudgetStatus[]> {
  const rows = await db.budget.findMany({ where: { userId: ctx.userId }, orderBy: { createdAt: "asc" } });
  if (!rows.length) return [];
  const month = DateTime.fromJSDate(clock(ctx), { zone: ctx.timezone }).toFormat("yyyy-MM");
  const range = monthRange(month, ctx.timezone);
  const sum = await summarize(ctx, range.from, range.to);
  return rows.map((b) => {
    const block = sum.currencies.find((c) => c.currency === b.currency);
    const spent = b.category ? (block?.byCategory.find((c) => c.category === b.category)?.amount ?? 0) : (block?.spent ?? 0);
    const limit = Number(b.amount);
    const percent = Math.round((spent / limit) * 100);
    return { id: b.id, category: b.category, currency: b.currency, limit, spent: round(spent), remaining: round(limit - spent), percent, state: percent >= 100 ? "over" : percent >= 80 ? "near" : "ok" };
  });
}

export async function budgetStatus(ctx: ServiceContext, category: ExpenseCategory | null, currency: string) {
  return (await listBudgets(ctx)).find((b) => b.category === category && b.currency === currency) ?? null;
}

/** After an expense is recorded: the budgets it moved that are now close to or past their limit (its category's, and the overall one). */
export async function alertsAfterExpense(ctx: ServiceContext, e: { category: ExpenseCategory; currency: string; kind: string }): Promise<BudgetStatus[]> {
  if (e.kind !== "EXPENSE") return [];
  return (await listBudgets(ctx)).filter((b) => b.currency === e.currency && (b.category === null || b.category === e.category) && b.state !== "ok");
}
