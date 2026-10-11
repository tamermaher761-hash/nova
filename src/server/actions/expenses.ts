"use server";
import { refresh } from "next/cache";
import { requireUserContext } from "@/server/auth/context";
import { throttle } from "@/server/security/shield";
import { addExpense, deleteExpense, importSms, EXPENSE_CATEGORIES, type SmsOutcome } from "@/server/services/expense.service";
import { createIngestToken, readSmsWithModel, revokeIngestToken } from "@/server/expenses/ingest";
import { ValidationError } from "@/server/errors";

export type AddExpenseInput = { amount: number; kind: "EXPENSE" | "INCOME"; merchant: string; category: string; date: string; currency: string };

export async function addExpenseAction(input: AddExpenseInput): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await requireUserContext();
  try {
    const category = (EXPENSE_CATEGORIES as readonly string[]).includes(input.category) ? input.category : "OTHER";
    await addExpense(ctx, { amount: Number(input.amount), kind: input.kind, merchant: input.merchant || null, category, date: input.date || null, currency: input.currency || undefined });
  } catch (e) {
    if (e instanceof ValidationError) return { ok: false, error: Object.values(e.fieldErrors ?? {})[0] ?? "بيانات غير صحيحة" };
    throw e;
  }
  refresh();
  return { ok: true };
}

export async function deleteExpenseAction(id: string) {
  const ctx = await requireUserContext();
  await deleteExpense(ctx, id);
  refresh();
}

/** A bank message pasted by hand. */
export async function importSmsAction(text: string): Promise<SmsOutcome | { status: "limit" }> {
  const ctx = await requireUserContext();
  if (!(await throttle(`sms-paste:${ctx.userId}`, 60, 3600_000)).ok) return { status: "limit" };
  const r = await importSms(ctx, text, { fallback: readSmsWithModel });
  if (r.status === "added") refresh();
  return r;
}

/** The secret is returned ONCE here; only its hash is kept. */
export async function createIngestTokenAction(name: string): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const ctx = await requireUserContext();
  try {
    const t = await createIngestToken(ctx.userId, name);
    refresh();
    return { ok: true, token: t.token };
  } catch (e) {
    if (e instanceof ValidationError) return { ok: false, error: Object.values(e.fieldErrors ?? {})[0] ?? "ما قدرت" };
    throw e;
  }
}

export async function revokeIngestTokenAction(id: string) {
  const ctx = await requireUserContext();
  await revokeIngestToken(ctx.userId, id);
  refresh();
}
