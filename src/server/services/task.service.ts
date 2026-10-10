import "server-only";
import type { z } from "zod";
import { db } from "@/server/db/client";
import type { Prisma, Task } from "@/generated/prisma/client";
import type { Priority, TaskStatus } from "@/generated/prisma/enums";
import { endOfLocalDayUtc, localDayRange, localToUtc, utcToLocalParts } from "@/lib/time";
import {
  TaskCreateSchema,
  TaskUpdateSchema,
  type TaskCreateInput,
  type TaskUpdateInput,
  type TaskView,
} from "@/lib/validation/task";
import { logActivity } from "@/server/activity/log";
import { NotFoundError, ValidationError } from "@/server/errors";
import { clock, type ServiceContext } from "./context";
import { syncTaskFollowUps } from "@/server/followups/planner";

// ---------------------------------------------------------------------------
// DTO — what leaves the service (serialisable, includes derived fields)
// ---------------------------------------------------------------------------

export type EffectiveStatus = TaskStatus | "OVERDUE";

export type TaskDTO = {
  id: string;
  title: string;
  description: string | null;
  priority: Priority;
  status: TaskStatus;
  effectiveStatus: EffectiveStatus;
  dueAt: string | null; // ISO UTC
  dueHasTime: boolean;
  dueLocal: { date: string; time: string | null } | null; // in the user's timezone
  estimatedMinutes: number | null;
  category: string | null;
  tags: string[];
  completedAt: string | null;
  createdAt: string;
};

const OPEN: TaskStatus[] = ["TODO", "IN_PROGRESS"];
const PRIORITY_RANK: Record<Priority, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

/** OVERDUE is derived, never stored: open + deadline passed. */
export function effectiveStatus(task: Pick<Task, "status" | "dueAt">, now: Date): EffectiveStatus {
  return OPEN.includes(task.status) && task.dueAt && task.dueAt < now ? "OVERDUE" : task.status;
}

function toDTO(task: Task, ctx: ServiceContext): TaskDTO {
  const local = task.dueAt ? utcToLocalParts(task.dueAt, ctx.timezone) : null;
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    priority: task.priority,
    status: task.status,
    effectiveStatus: effectiveStatus(task, clock(ctx)),
    dueAt: task.dueAt?.toISOString() ?? null,
    dueHasTime: task.dueHasTime,
    dueLocal: local ? { date: local.date, time: task.dueHasTime ? local.time : null } : null,
    estimatedMinutes: task.estimatedMinutes,
    category: task.category,
    tags: Array.isArray(task.tags) ? (task.tags as unknown[]).filter((t): t is string => typeof t === "string") : [],
    completedAt: task.completedAt?.toISOString() ?? null,
    createdAt: task.createdAt.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const fieldErrors: Record<string, string> = {};
  for (const i of r.error.issues) fieldErrors[String(i.path[0] ?? "form")] ??= i.message;
  throw new ValidationError("Invalid task input", fieldErrors);
}

/** Local {date,time} → UTC instant. Date-only = end of that local day. */
function resolveDue(due: { date: string; time: string | null } | null | undefined, tz: string) {
  if (!due) return { dueAt: null, dueHasTime: false };
  if (due.time) {
    const r = localToUtc(due.date, due.time, tz);
    if (!r.ok) throw new ValidationError("Invalid due date", { due: "التاريخ أو الوقت غير صحيح" });
    return { dueAt: r.utc, dueHasTime: true };
  }
  const end = endOfLocalDayUtc(due.date, tz);
  if (!end) throw new ValidationError("Invalid due date", { due: "التاريخ غير صحيح" });
  return { dueAt: end, dueHasTime: false };
}

async function findOwned(ctx: ServiceContext, id: string, tx: Prisma.TransactionClient = db) {
  const task = await tx.task.findFirst({ where: { id, userId: ctx.userId, deletedAt: null } });
  if (!task) throw new NotFoundError("Task");
  return task;
}

function sortOpen(a: Task, b: Task) {
  const ad = a.dueAt?.getTime() ?? Infinity;
  const bd = b.dueAt?.getTime() ?? Infinity;
  if (ad !== bd) return ad - bd;
  const p = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  return p !== 0 ? p : b.createdAt.getTime() - a.createdAt.getTime();
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export async function listTasks(ctx: ServiceContext, view: TaskView): Promise<TaskDTO[]> {
  const base = { userId: ctx.userId, deletedAt: null };
  const { end: endOfToday } = localDayRange(ctx.timezone, clock(ctx));

  let tasks: Task[];
  switch (view) {
    case "today": // overdue + due today
      tasks = await db.task.findMany({ where: { ...base, status: { in: OPEN }, dueAt: { lt: endOfToday } }, take: 200 });
      break;
    case "upcoming":
      tasks = await db.task.findMany({ where: { ...base, status: { in: OPEN }, dueAt: { gte: endOfToday } }, take: 200 });
      break;
    case "all":
      tasks = await db.task.findMany({ where: { ...base, status: { in: OPEN } }, take: 200 });
      break;
    case "completed":
      return (
        await db.task.findMany({ where: { ...base, status: "COMPLETED" }, orderBy: { completedAt: "desc" }, take: 50 })
      ).map((t) => toDTO(t, ctx));
  }
  return tasks.sort(sortOpen).map((t) => toDTO(t, ctx));
}

export async function getTask(ctx: ServiceContext, id: string): Promise<TaskDTO> {
  return toDTO(await findOwned(ctx, id), ctx);
}

export async function countTasks(ctx: ServiceContext) {
  const now = clock(ctx);
  const { end } = localDayRange(ctx.timezone, now);
  const base = { userId: ctx.userId, deletedAt: null, status: { in: OPEN } };
  const [overdue, dueToday, open] = await Promise.all([
    db.task.count({ where: { ...base, dueAt: { lt: now } } }),
    db.task.count({ where: { ...base, dueAt: { gte: now, lt: end } } }),
    db.task.count({ where: base }),
  ]);
  return { overdue, dueToday, open };
}

// ---------------------------------------------------------------------------
// Commands (each writes its Activity row in the same transaction)
// ---------------------------------------------------------------------------

/** `input` is validated here (TaskCreateInput shape) — callers may pass raw JSON / form data. */
export async function createTask(ctx: ServiceContext, input: TaskCreateInput | unknown): Promise<TaskDTO> {
  const data = parse(TaskCreateSchema, input);
  const due = resolveDue(data.due, ctx.timezone);

  const task = await db.$transaction(async (tx) => {
    const created = await tx.task.create({
      data: {
        userId: ctx.userId,
        title: data.title,
        description: data.description ?? null,
        priority: data.priority,
        ...due,
        estimatedMinutes: data.estimatedMinutes,
        category: data.category ?? null,
        tags: data.tags,
        source: ctx.actor === "AI" ? "AI_CHAT" : "MANUAL",
      },
    });
    await logActivity(tx, {
      userId: ctx.userId,
      actor: ctx.actor,
      action: "task.created",
      entityType: "TASK",
      entityId: created.id,
      summary: `أضفت مهمة: ${created.title}`,
    });
    await syncTaskFollowUps(tx, created, clock(ctx));
    return created;
  });
  return toDTO(task, ctx);
}

export async function updateTask(ctx: ServiceContext, id: string, input: TaskUpdateInput | unknown): Promise<TaskDTO> {
  const data = parse(TaskUpdateSchema, input);

  const task = await db.$transaction(async (tx) => {
    const current = await findOwned(ctx, id, tx);
    const patch: Prisma.TaskUpdateInput = {};

    if (data.title !== undefined) patch.title = data.title;
    if (data.description !== undefined) patch.description = data.description;
    if (data.priority !== undefined) patch.priority = data.priority;
    if (data.estimatedMinutes !== undefined) patch.estimatedMinutes = data.estimatedMinutes;
    if (data.category !== undefined) patch.category = data.category;
    if (data.tags !== undefined) patch.tags = data.tags;
    if (data.due !== undefined) Object.assign(patch, resolveDue(data.due, ctx.timezone));
    if (data.status !== undefined && data.status !== current.status) {
      patch.status = data.status;
      patch.completedAt = data.status === "COMPLETED" ? clock(ctx) : null;
    }

    // Record only what actually changed.
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const [key, to] of Object.entries(patch)) {
      const from = current[key as keyof Task];
      const norm = (v: unknown) => (v instanceof Date ? v.toISOString() : JSON.stringify(v));
      if (key !== "completedAt" && norm(from) !== norm(to)) changes[key] = { from, to };
    }
    if (Object.keys(changes).length === 0) return current;

    const updated = await tx.task.update({ where: { id: current.id }, data: patch });
    const action =
      changes.status && data.status === "COMPLETED"
        ? "task.completed"
        : changes.status && current.status === "COMPLETED"
          ? "task.reopened"
          : changes.dueAt
            ? "task.rescheduled"
            : "task.updated";
    const summary = {
      "task.completed": `أنجزت: ${updated.title}`,
      "task.reopened": `أعدت فتح: ${updated.title}`,
      "task.rescheduled": `غيّرت موعد: ${updated.title}`,
      "task.updated": `عدّلت مهمة: ${updated.title}`,
    }[action];

    await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action, entityType: "TASK", entityId: id, summary, changes });
    await syncTaskFollowUps(tx, updated, clock(ctx));
    return updated;
  });
  return toDTO(task, ctx);
}

export function setTaskCompleted(ctx: ServiceContext, id: string, completed: boolean) {
  return updateTask(ctx, id, { status: completed ? "COMPLETED" : "TODO" });
}

/** Soft delete — the row stays for undo and for the activity history. */
export async function deleteTask(ctx: ServiceContext, id: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const current = await findOwned(ctx, id, tx);
    const deleted = await tx.task.update({ where: { id: current.id }, data: { deletedAt: clock(ctx) } });
    await syncTaskFollowUps(tx, deleted, clock(ctx));
    await logActivity(tx, {
      userId: ctx.userId,
      actor: ctx.actor,
      action: "task.deleted",
      entityType: "TASK",
      entityId: id,
      summary: `حذفت مهمة: ${current.title}`,
    });
  });
}

export async function restoreTask(ctx: ServiceContext, id: string): Promise<TaskDTO> {
  const task = await db.$transaction(async (tx) => {
    const current = await tx.task.findFirst({ where: { id, userId: ctx.userId, deletedAt: { not: null } } });
    if (!current) throw new NotFoundError("Task");
    const restored = await tx.task.update({ where: { id }, data: { deletedAt: null } });
    await syncTaskFollowUps(tx, restored, clock(ctx));
    await logActivity(tx, {
      userId: ctx.userId,
      actor: ctx.actor,
      action: "task.restored",
      entityType: "TASK",
      entityId: id,
      summary: `رجّعت مهمة: ${current.title}`,
    });
    return restored;
  });
  return toDTO(task, ctx);
}

/** Text search in title/description (open first). */
export async function searchTasks(ctx: ServiceContext, query: string, limit = 10): Promise<TaskDTO[]> {
  const q = query.trim();
  if (!q) return [];
  const tasks = await db.task.findMany({
    where: { userId: ctx.userId, deletedAt: null, OR: [{ title: { contains: q, mode: "insensitive" } }, { description: { contains: q, mode: "insensitive" } }] },
    take: 50,
  });
  return tasks
    .sort((a, b) => Number(a.status === "COMPLETED") - Number(b.status === "COMPLETED") || sortOpen(a, b))
    .slice(0, limit)
    .map((t) => toDTO(t, ctx));
}
