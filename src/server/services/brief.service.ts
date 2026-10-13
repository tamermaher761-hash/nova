import "server-only";
import { DateTime } from "luxon";
import { db } from "@/server/db/client";
import { clock, type ServiceContext } from "./context";
import * as events from "./event.service";
import * as tasks from "./task.service";
import * as expenses from "./expense.service";
import * as budgets from "./budget.service";
import * as habits from "./habit.service";
import * as lists from "./list.service";

/**
 * One call that gathers a person's day or week: the agenda, what is due, money, habits, open lists. The model only has to
 * turn these facts into a few warm sentences — it never has to go and fetch each piece (and risk skipping one).
 */
export type BriefKind = "today" | "tomorrow" | "week_ahead" | "week_review";

export async function brief(ctx: ServiceContext, kind: BriefKind) {
  const zone = ctx.timezone;
  const now = DateTime.fromJSDate(clock(ctx), { zone });
  const today = now.startOf("day");
  const review = kind === "week_review";
  const from = review ? today.minus({ days: 6 }) : kind === "tomorrow" ? today.plus({ days: 1 }) : today;
  const to = review ? today : kind === "tomorrow" ? today.plus({ days: 1 }) : kind === "week_ahead" ? today.plus({ days: 6 }) : today;
  const f = from.toFormat("yyyy-MM-dd");
  const t = to.toFormat("yyyy-MM-dd");

  const [evs, open, spend, bs, hs, ls] = await Promise.all([
    events.listEvents(ctx, { from: from.toJSDate(), to: to.endOf("day").toJSDate() }),
    tasks.listTasks(ctx, "all"),
    expenses.summarize(ctx, f, t),
    budgets.listBudgets(ctx),
    habits.listHabits(ctx),
    lists.allLists(ctx),
  ]);

  const out: Record<string, unknown> = { kind, from: f, to: t, today: today.toFormat("yyyy-MM-dd") };
  const line = (e: events.EventDTO) => `${e.start.date} ${e.start.time ?? "طوال اليوم"}${e.end?.time ? `–${e.end.time}` : ""} ${e.title}${e.location ? ` @ ${e.location}` : ""}${e.isOccurrence ? " ↻" : ""}`;

  if (review) {
    const done = await db.task.count({ where: { userId: ctx.userId, deletedAt: null, status: "COMPLETED", completedAt: { gte: from.toJSDate(), lte: to.endOf("day").toJSDate() } } });
    out.events_attended = evs.filter((e) => new Date(e.startAt) < now.toJSDate() && e.status !== "CANCELLED").length;
    out.tasks_completed = done;
    out.tasks_still_overdue = open.filter((x) => x.effectiveStatus === "OVERDUE").map((x) => x.title).slice(0, 8);
  } else {
    out.events = evs.filter((e) => e.status !== "CANCELLED").map(line);
    const end = to.endOf("day").toJSDate();
    out.tasks_due = open.filter((x) => x.dueAt && new Date(x.dueAt) <= end && x.effectiveStatus !== "OVERDUE").map((x) => `${x.title}${x.dueLocal?.time ? ` (${x.dueLocal.time})` : ""}`).slice(0, 12);
    out.tasks_overdue = open.filter((x) => x.effectiveStatus === "OVERDUE").map((x) => x.title).slice(0, 8);
  }

  out.spending = spend.currencies.map((c) => ({ currency: c.currency, spent: c.spent, income: c.income, top_categories: c.byCategory.slice(0, 3).map((x) => `${x.category} ${x.amount}`) }));
  const hot = bs.filter((b) => b.state !== "ok");
  if (hot.length) out.budget_alerts = hot.map((b) => `${b.category ?? "الإجمالي"}: ${b.spent}/${b.limit} ${b.currency} (${b.percent}%)`);
  if (hs.length) out.habits = hs.map((h) => `${h.name}: ${h.doneToday ? "✓ اليوم" : "لسا اليوم"} · سلسلة ${h.streak} · ${h.last7}/${h.perWeek} هالأسبوع`);
  const openLists = ls.filter((l) => l.open.length);
  if (openLists.length) out.open_lists = openLists.map((l) => `${l.name}: ${l.open.length} عنصر`);
  out.instruction = "Turn this into a short, warm, useful brief in their dialect: lead with what matters most (a clash, something overdue, a budget alert), then the rest in a few lines. Only facts from here; skip empty sections.";
  return out;
}
