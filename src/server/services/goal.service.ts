import "server-only";
import { z } from "zod";
import { DateTime } from "luxon";
import { db } from "@/server/db/client";
import { logActivity } from "@/server/activity/log";
import { NotFoundError, ValidationError } from "@/server/errors";
import { endOfLocalDayUtc, utcToLocalParts } from "@/lib/time";
import { clock, type ServiceContext } from "./context";
import * as tasks from "./task.service";

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const GoalCreateSchema = z.object({
  title: z.string().trim().min(2).max(200),
  why: z.string().trim().max(500).optional(),
  description: z.string().trim().max(2000).optional(),
  targetDate: DATE.nullable().optional(),
  milestones: z.array(z.object({ title: z.string().trim().min(1).max(200), dueDate: DATE.nullable().optional() })).max(12).default([]),
  firstTasks: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        due: z.object({ date: DATE, time: z.string().nullable() }).nullable().optional(),
        estimatedMinutes: z.number().int().min(1).max(1440).nullable().optional(),
        milestoneIndex: z.number().int().min(0).max(11).nullable().optional(),
      }),
    )
    .max(10)
    .default([]),
});

export type GoalDTO = {
  id: string;
  title: string;
  why: string | null;
  status: string;
  targetDate: string | null; // local YYYY-MM-DD
  daysLeft: number | null;
  progress: number; // 0–100
  milestones: { id: string; title: string; dueDate: string | null; done: boolean }[];
  tasks: { total: number; done: number; open: { id: string; title: string; due: string | null }[] };
  nextMilestone: string | null;
};

const localDate = (d: Date | null, tz: string) => (d ? utcToLocalParts(d, tz).date : null);
const toUtcDate = (d: string | null | undefined, tz: string) => {
  if (!d) return null;
  const r = endOfLocalDayUtc(d, tz);
  if (!r) throw new ValidationError("Invalid date", { targetDate: "التاريخ غير صحيح" });
  return r;
};

/** Milestones carry most of the weight; linked tasks fill in between. */
export function computeProgress(m: { total: number; done: number }, t: { total: number; done: number }) {
  const mr = m.total ? m.done / m.total : null;
  const tr = t.total ? t.done / t.total : null;
  const v = mr !== null && tr !== null ? mr * 0.6 + tr * 0.4 : (mr ?? tr ?? 0);
  return Math.round(v * 100);
}

const include = {
  milestones: { orderBy: { order: "asc" as const } },
  tasks: { where: { deletedAt: null }, orderBy: { dueAt: "asc" as const } },
};
type Loaded = NonNullable<Awaited<ReturnType<typeof loadOne>>>;
const loadOne = (ctx: ServiceContext, id: string) => db.goal.findFirst({ where: { id, userId: ctx.userId, deletedAt: null }, include });

function toDTO(g: Loaded, ctx: ServiceContext): GoalDTO {
  const tz = ctx.timezone;
  const done = (s: string) => s === "COMPLETED";
  const ms = g.milestones.map((m) => ({ id: m.id, title: m.title, dueDate: localDate(m.dueDate, tz), done: !!m.completedAt }));
  const live = g.tasks.filter((t) => t.status !== "CANCELLED");
  const t = { total: live.length, done: live.filter((x) => done(x.status)).length };
  const target = localDate(g.targetDate, tz);
  const today = DateTime.fromJSDate(clock(ctx), { zone: tz }).startOf("day");
  return {
    id: g.id,
    title: g.title,
    why: g.why,
    status: g.status,
    targetDate: target,
    daysLeft: target ? Math.round(DateTime.fromISO(target, { zone: tz }).diff(today, "days").days) : null,
    progress: g.status === "COMPLETED" ? 100 : computeProgress({ total: ms.length, done: ms.filter((m) => m.done).length }, t),
    milestones: ms,
    tasks: {
      ...t,
      open: live
        .filter((x) => !done(x.status))
        .slice(0, 6)
        .map((x) => ({ id: x.id, title: x.title, due: localDate(x.dueAt, tz) })),
    },
    nextMilestone: ms.find((m) => !m.done)?.title ?? null,
  };
}

export async function listGoals(ctx: ServiceContext, opts: { includeDone?: boolean } = {}): Promise<GoalDTO[]> {
  const rows = await db.goal.findMany({
    where: { userId: ctx.userId, deletedAt: null, ...(opts.includeDone ? {} : { status: { in: ["ACTIVE", "PAUSED"] } }) },
    include,
    orderBy: [{ status: "asc" }, { targetDate: "asc" }, { createdAt: "desc" }],
    take: 30,
  });
  return rows.map((g) => toDTO(g, ctx));
}

export async function getGoal(ctx: ServiceContext, id: string): Promise<GoalDTO> {
  const g = await loadOne(ctx, id);
  if (!g) throw new NotFoundError("Goal");
  return toDTO(g, ctx);
}

/** A goal + its milestones in one transaction, then the first concrete tasks linked to it. */
export async function createGoal(ctx: ServiceContext, input: unknown): Promise<GoalDTO> {
  const r = GoalCreateSchema.safeParse(input);
  if (!r.success) throw new ValidationError("Invalid goal", { form: r.error.issues[0]?.message ?? "invalid" });
  const d = r.data;
  const goal = await db.$transaction(async (tx) => {
    const g = await tx.goal.create({
      data: {
        userId: ctx.userId,
        title: d.title,
        why: d.why ?? null,
        description: d.description ?? null,
        targetDate: toUtcDate(d.targetDate, ctx.timezone),
        source: ctx.actor === "AI" ? "AI_CHAT" : "MANUAL",
        milestones: {
          create: d.milestones.map((m, i) => ({ userId: ctx.userId, title: m.title, order: i, dueDate: toUtcDate(m.dueDate, ctx.timezone) })),
        },
      },
      include: { milestones: { orderBy: { order: "asc" } } },
    });
    await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action: "goal.created", entityType: "GOAL", entityId: g.id, summary: `هدف جديد: ${g.title}` });
    return g;
  });
  for (const t of d.firstTasks) {
    const created = await tasks.createTask(ctx, { title: t.title, due: t.due ?? null, estimatedMinutes: t.estimatedMinutes ?? null });
    const milestoneId = t.milestoneIndex != null ? goal.milestones[t.milestoneIndex]?.id : undefined;
    await db.task.update({ where: { id: created.id }, data: { goalId: goal.id, milestoneId: milestoneId ?? null } });
  }
  return getGoal(ctx, goal.id);
}

export async function setMilestoneDone(ctx: ServiceContext, milestoneId: string, done: boolean): Promise<GoalDTO> {
  const m = await db.goalMilestone.findFirst({ where: { id: milestoneId, userId: ctx.userId } });
  if (!m) throw new NotFoundError("Milestone");
  await db.$transaction(async (tx) => {
    await tx.goalMilestone.update({ where: { id: m.id }, data: { completedAt: done ? clock(ctx) : null } });
    await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action: done ? "milestone.completed" : "milestone.reopened", entityType: "MILESTONE", entityId: m.id, summary: `${done ? "أنجزت" : "رجّعت"}: ${m.title}` });
  });
  return syncGoal(ctx, m.goalId);
}

/** Link an existing task to a goal (e.g. "هاي المهمة من ضمن هدف التعلم"). */
export async function linkTask(ctx: ServiceContext, goalId: string, taskId: string) {
  const [g, t] = await Promise.all([loadOne(ctx, goalId), db.task.findFirst({ where: { id: taskId, userId: ctx.userId, deletedAt: null } })]);
  if (!g || !t) throw new NotFoundError("Goal");
  await db.task.update({ where: { id: t.id }, data: { goalId: g.id } });
  return syncGoal(ctx, g.id);
}

export async function setGoalStatus(ctx: ServiceContext, id: string, status: "ACTIVE" | "PAUSED" | "COMPLETED" | "ABANDONED") {
  const g = await loadOne(ctx, id);
  if (!g) throw new NotFoundError("Goal");
  await db.$transaction(async (tx) => {
    await tx.goal.update({ where: { id }, data: { status } });
    await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action: "goal.status", entityType: "GOAL", entityId: id, summary: `${g.title} → ${status}` });
  });
  return getGoal(ctx, id);
}

export async function deleteGoal(ctx: ServiceContext, id: string) {
  const g = await loadOne(ctx, id);
  if (!g) throw new NotFoundError("Goal");
  await db.$transaction(async (tx) => {
    await tx.goal.update({ where: { id }, data: { deletedAt: clock(ctx) } });
    await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action: "goal.deleted", entityType: "GOAL", entityId: id, summary: `حذفت الهدف: ${g.title}` });
  });
  return { id, title: g.title };
}

/** Re-cache progress (used by lists that sort by it) and return the fresh DTO. */
async function syncGoal(ctx: ServiceContext, goalId: string) {
  const dto = await getGoal(ctx, goalId);
  await db.goal.update({ where: { id: goalId }, data: { progress: dto.progress } });
  return dto;
}
