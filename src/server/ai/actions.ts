import "server-only";
import { z } from "zod";
import { translate } from "@/lib/i18n/translate";
import { DateTime } from "luxon";
import { db } from "@/server/db/client";
import type { Prisma } from "@/generated/prisma/client";
import type { ConfirmationMode } from "@/generated/prisma/enums";
import { NotFoundError } from "@/server/errors";
import type { ServiceContext } from "@/server/services/context";
import * as events from "@/server/services/event.service";
import * as tasks from "@/server/services/task.service";
import * as reminders from "@/server/services/reminder.service";
import * as memory from "@/server/services/memory.service";
import * as goals from "@/server/services/goal.service";
import * as expenses from "@/server/services/expense.service";
import * as budgets from "@/server/services/budget.service";
import * as lists from "@/server/services/list.service";
import * as habits from "@/server/services/habit.service";

/**
 * Write actions the agent can perform, in ONE registry so that a confirmed
 * PendingAction runs exactly the same code path as a direct tool call.
 * Each returns a short Arabic line describing what happened.
 */
type Executor = (ctx: ServiceContext, args: Record<string, unknown>) => Promise<{ text: string; data?: unknown }>;

const fmt = (iso: string, tz: string, allDay: boolean, locale: "ar" | "en" = "ar") =>
  DateTime.fromISO(iso, { zone: tz }).setLocale(locale).toFormat(allDay ? "cccc d LLLL" : locale === "ar" ? "cccc d LLLL، h:mm a" : "cccc d LLLL, h:mm a");

export const EXECUTORS = {
  create_event: async (ctx, a) => {
    const e = await events.createEvent(ctx, a);
    return { text: `📅 أضفت: ${e.title} — ${fmt(e.startAt, ctx.timezone, e.allDay, ctx.locale)}`, data: e };
  },
  /** A whole table of appointments in one go: each row on its own, so one bad row never loses the others. */
  create_events: async (ctx, { items }) => {
    const created: events.EventDTO[] = [];
    const failed: { title: string; reason: string }[] = [];
    for (const item of items as Record<string, unknown>[]) {
      try {
        created.push(await events.createEvent(ctx, item));
      } catch (e) {
        failed.push({ title: String(item.title ?? "?"), reason: e instanceof Error ? e.message : "invalid" });
      }
    }
    return { text: `📅 أضفت ${created.length} موعد${failed.length ? ` · ${failed.length} ما انضافت` : ""}`, data: { created, failed } };
  },
  update_event: async (ctx, { id, scope, ...patch }) => {
    const e = await events.updateEvent(ctx, String(id), patch, scope as events.Scope | undefined);
    return { text: `✏️ عدّلت: ${e.title} — ${fmt(e.startAt, ctx.timezone, e.allDay, ctx.locale)}`, data: e };
  },
  delete_event: async (ctx, { id, scope }) => {
    const e = await events.deleteEvent(ctx, String(id), scope as events.Scope | undefined);
    return { text: `🗑️ حذفت الموعد: ${e.title}`, data: { id: e.id } };
  },
  create_task: async (ctx, a) => {
    const t = await tasks.createTask(ctx, a);
    return { text: `✅ أضفت مهمة: ${t.title}`, data: t };
  },
  update_task: async (ctx, { id, ...patch }) => {
    const t = await tasks.updateTask(ctx, String(id), patch);
    return { text: `✏️ عدّلت المهمة: ${t.title}`, data: t };
  },
  delete_task: async (ctx, { id }) => {
    const t = await tasks.getTask(ctx, String(id));
    await tasks.deleteTask(ctx, String(id));
    return { text: `🗑️ حذفت المهمة: ${t.title}`, data: { id: t.id } };
  },
  create_reminder: async (ctx, a) => {
    const r = await reminders.createReminder(ctx, a);
    return { text: `⏰ رح ذكّرك: ${r.message} — ${fmt(r.remindAt, ctx.timezone, false, ctx.locale)}`, data: r };
  },
  cancel_reminder: async (ctx, { id }) => {
    const r = await reminders.cancelReminder(ctx, String(id));
    return { text: `🔕 لغيت التذكير: ${r.message}`, data: { id: r.id } };
  },
  save_memory: async (ctx, a) => {
    const m = await memory.saveMemory(ctx, a);
    return { text: `🧠 رح أتذكّر: ${m.content}`, data: { id: m.id } };
  },
  delete_memory: async (ctx, { id }) => {
    await memory.deleteMemory(ctx, String(id));
    return { text: "🧠 نسيتها، انحذفت من ذاكرتي.", data: { id } };
  },
  add_expense: async (ctx, a) => {
    const e = await expenses.addExpense(ctx, a);
    return { text: `💸 سجّلت ${e.kind === "INCOME" ? "دخل" : "مصروف"}: ${e.amount} ${e.currency}${e.merchant ? ` — ${e.merchant}` : ""}`, data: e };
  },
  update_expense: async (ctx, { id, ...patch }) => {
    const e = await expenses.updateExpense(ctx, String(id), patch);
    return { text: `✏️ عدّلت المصروف: ${e.amount} ${e.currency}${e.merchant ? ` — ${e.merchant}` : ""}`, data: e };
  },
  set_budget: async (ctx, a) => {
    const b = await budgets.setBudget(ctx, a);
    return { text: `🎯 ميزانية ${b?.category ?? "الشهر"}: ${b?.limit} ${b?.currency}`, data: b };
  },
  remove_budget: async (ctx, { category }) => {
    await budgets.removeBudget(ctx, (category as never) ?? null);
    return { text: "🎯 شلت الميزانية.", data: null };
  },
  list_add: async (ctx, { name, items }) => {
    const r = await lists.addToList(ctx, String(name), items as string[]);
    return { text: `📝 ${r.list.name}: ضفت ${r.added.length}${r.alreadyThere.length ? ` (${r.alreadyThere.length} موجودة)` : ""}`, data: r };
  },
  list_change: async (ctx, { name, matches, action }) => {
    const r = await lists.changeItems(ctx, String(name), matches === "all" ? "all" : (matches as string[]), action as "check" | "uncheck" | "remove");
    return { text: `📝 ${r.list.name}: ${action === "remove" ? "شلت" : action === "check" ? "شطبت" : "رجّعت"} ${r.changed.length}`, data: r };
  },
  list_clear_done: async (ctx, { name }) => {
    const r = await lists.clearDone(ctx, String(name));
    return { text: `📝 ${r.list.name}: نظّفت ${r.removed} منجزة`, data: r };
  },
  delete_list: async (ctx, { name }) => {
    const r = await lists.deleteList(ctx, String(name));
    return { text: `🗑️ حذفت القائمة: ${r.name}`, data: r };
  },
  save_note: async (ctx, a) => {
    const n = await lists.saveNote(ctx, a as { title?: string; content: string });
    return { text: `🗒️ حفظت الملاحظة${n.title ? `: ${n.title}` : ""}`, data: n };
  },
  delete_note: async (ctx, { id }) => {
    await lists.deleteNote(ctx, String(id));
    return { text: "🗑️ حذفت الملاحظة.", data: { id } };
  },
  create_habit: async (ctx, a) => {
    const h = await habits.createHabit(ctx, a as { name: string; perWeek?: number });
    return { text: h.existed ? `🔁 العادة موجودة: ${h.name}` : `🔁 عادة جديدة: ${h.name}`, data: h };
  },
  log_habit: async (ctx, { name, date, done }) => {
    const h = await habits.logHabit(ctx, String(name), { date: date as string | undefined, done: done as boolean | undefined });
    return { text: `🔁 ${h.name}: ${h.done ? "✓" : "رجّعتها"} · سلسلة ${h.streak}`, data: h };
  },
  delete_habit: async (ctx, { name }) => {
    const h = await habits.deleteHabit(ctx, String(name));
    return { text: `🗑️ حذفت العادة: ${h.name}`, data: h };
  },
  delete_expense: async (ctx, { id }) => {
    await expenses.deleteExpense(ctx, String(id));
    return { text: "🗑️ انحذف المصروف.", data: { id } };
  },
  create_goal: async (ctx, a) => {
    const g = await goals.createGoal(ctx, a);
    return { text: `🎯 هدف جديد: ${g.title} — ${g.milestones.length} مراحل`, data: g };
  },
  complete_milestone: async (ctx, { id, done }) => {
    const g = await goals.setMilestoneDone(ctx, String(id), done !== false);
    return { text: `🏁 ${g.title}: صرت ${g.progress}%`, data: g };
  },
  set_goal_status: async (ctx, { id, status }) => {
    const g = await goals.setGoalStatus(ctx, String(id), status as "ACTIVE" | "PAUSED" | "COMPLETED" | "ABANDONED");
    const text = status === "COMPLETED" ? `🎯 ${g.title}: مبروك، خلص! 🎉` : status === "PAUSED" ? `🎯 ${g.title}: وقّفته مؤقتاً` : status === "ABANDONED" ? `🎯 ${g.title}: لغيته` : `🎯 ${g.title}: رجع شغّال`;
    return { text, data: g };
  },
  delete_goal: async (ctx, { id }) => {
    const g = await goals.deleteGoal(ctx, String(id));
    return { text: `🗑️ حذفت الهدف: ${g.title}`, data: g };
  },
} satisfies Record<string, Executor>;

export type ActionName = keyof typeof EXECUTORS;
export type Risk = "write" | "destructive" | "consent";

export const RISK: Record<ActionName, Risk> = {
  create_event: "write",
  create_events: "write",
  update_event: "write",
  delete_event: "destructive",
  create_task: "write",
  update_task: "write",
  delete_task: "destructive",
  create_reminder: "write",
  cancel_reminder: "write",
  save_memory: "consent", // personal data: only with the user's explicit OK
  delete_memory: "destructive",
  add_expense: "write",
  delete_expense: "destructive",
  update_expense: "write",
  set_budget: "write",
  remove_budget: "write",
  list_add: "write",
  list_change: "write",
  list_clear_done: "write",
  delete_list: "destructive",
  save_note: "write",
  delete_note: "destructive",
  create_habit: "write",
  log_habit: "write",
  delete_habit: "destructive",
  create_goal: "write",
  complete_milestone: "write",
  set_goal_status: "write",
  delete_goal: "destructive",
};

/** Policy from the user's Settings. Deletes ALWAYS need a human click. */
export function needsConfirmation(action: ActionName, mode: ConfirmationMode, opts: { userAsked?: boolean } = {}): boolean {
  if (RISK[action] === "destructive") return true;
  if (RISK[action] === "consent") return !opts.userAsked;
  return mode === "ALWAYS_ASK";
}

const PENDING_TTL_MS = 30 * 60_000;

export async function createPendingAction(
  ctx: ServiceContext,
  conversationId: string,
  action: ActionName,
  args: Record<string, unknown>,
  summary: string,
) {
  return db.pendingAction.create({
    data: {
      userId: ctx.userId,
      conversationId,
      toolName: action,
      args: args as Prisma.InputJsonValue,
      summary,
      expiresAt: new Date((ctx.now ?? new Date()).getTime() + PENDING_TTL_MS),
    },
  });
}

const ActionNameSchema = z.enum(Object.keys(EXECUTORS) as [ActionName, ...ActionName[]]);

/**
 * Executes or rejects a pending action — called ONLY from a user click
 * (server action), never by the model. Atomic status flip prevents double runs.
 */
export async function decidePendingAction(ctx: ServiceContext, id: string, approve: boolean) {
  const now = ctx.now ?? new Date();
  const said = (text: string) => translate(ctx.locale ?? "ar", text); // the answer is written in the person's language
  const pa = await db.pendingAction.findFirst({ where: { id, userId: ctx.userId } });
  if (!pa) throw new NotFoundError("PendingAction");
  if (pa.status !== "AWAITING_CONFIRMATION") return { status: pa.status, text: null as string | null, conversationId: pa.conversationId };

  if (pa.expiresAt < now) {
    await db.pendingAction.update({ where: { id }, data: { status: "EXPIRED", decidedAt: now } });
    return { status: "EXPIRED" as const, text: said("⌛ انتهت صلاحية الطلب. احكيلي مرة ثانية إذا بدك."), conversationId: pa.conversationId };
  }

  // Claim it (only one request can move it out of AWAITING_CONFIRMATION).
  const claimed = await db.pendingAction.updateMany({
    where: { id, userId: ctx.userId, status: "AWAITING_CONFIRMATION" },
    data: { status: approve ? "CONFIRMED" : "REJECTED", decidedAt: now },
  });
  if (claimed.count === 0) return { status: "CONFIRMED" as const, text: null, conversationId: pa.conversationId };
  if (!approve) return { status: "REJECTED" as const, text: said("تمام، ما عملت شي. 👍"), conversationId: pa.conversationId };

  const action = ActionNameSchema.parse(pa.toolName);
  try {
    const result = await EXECUTORS[action]({ ...ctx, actor: "AI" }, pa.args as Record<string, unknown>);
    await db.pendingAction.update({
      where: { id },
      data: { status: "EXECUTED", result: (result.data ?? null) as Prisma.InputJsonValue },
    });
    return { status: "EXECUTED" as const, text: said(result.text), conversationId: pa.conversationId };
  } catch (error) {
    await db.pendingAction.update({ where: { id }, data: { status: "FAILED", result: { error: String(error) } } });
    return { status: "FAILED" as const, text: said("ما قدرت أنفّذها. يمكن العنصر انحذف أو تغيّر."), conversationId: pa.conversationId };
  }
}
