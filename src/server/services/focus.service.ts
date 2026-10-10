import "server-only";
import { db } from "@/server/db/client";
import { logActivity } from "@/server/activity/log";
import { NotFoundError } from "@/server/errors";
import { clock, type ServiceContext } from "./context";
import { setTaskCompleted } from "./task.service";

export type FocusDTO = { id: string; taskId: string | null; title: string; plannedMinutes: number; startedAt: string };

/** Starts a focus session (ending any running one). */
export async function startFocus(ctx: ServiceContext, input: { taskId?: string | null; minutes: number }): Promise<FocusDTO> {
  const minutes = Math.min(240, Math.max(5, Math.round(input.minutes)));
  const now = clock(ctx);
  const task = input.taskId ? await db.task.findFirst({ where: { id: input.taskId, userId: ctx.userId, deletedAt: null } }) : null;
  if (input.taskId && !task) throw new NotFoundError("Task");
  const s = await db.$transaction(async (tx) => {
    await tx.focusSession.updateMany({ where: { userId: ctx.userId, endedAt: null }, data: { endedAt: now } });
    const created = await tx.focusSession.create({ data: { userId: ctx.userId, taskId: task?.id ?? null, plannedMinutes: minutes, startedAt: now } });
    if (task && task.status === "TODO") await tx.task.update({ where: { id: task.id }, data: { status: "IN_PROGRESS" } });
    await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action: "focus.started", entityType: "TASK", entityId: task?.id ?? created.id, summary: `بلّشت تركيز ${minutes} د${task ? `: ${task.title}` : ""}` });
    return created;
  });
  return { id: s.id, taskId: s.taskId, title: task?.title ?? "جلسة تركيز", plannedMinutes: s.plannedMinutes, startedAt: s.startedAt.toISOString() };
}

export async function activeFocus(ctx: ServiceContext): Promise<FocusDTO | null> {
  const s = await db.focusSession.findFirst({ where: { userId: ctx.userId, endedAt: null }, include: { task: true }, orderBy: { startedAt: "desc" } });
  return s ? { id: s.id, taskId: s.taskId, title: s.task?.title ?? "جلسة تركيز", plannedMinutes: s.plannedMinutes, startedAt: s.startedAt.toISOString() } : null;
}

export async function finishFocus(ctx: ServiceContext, id: string, opts: { taskDone: boolean }) {
  const s = await db.focusSession.findFirst({ where: { id, userId: ctx.userId, endedAt: null } });
  if (!s) throw new NotFoundError("FocusSession");
  await db.focusSession.update({ where: { id }, data: { endedAt: clock(ctx), completed: opts.taskDone } });
  if (opts.taskDone && s.taskId) await setTaskCompleted(ctx, s.taskId, true);
}
