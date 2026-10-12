"use server";
import { refresh } from "next/cache";
import { requireUserContext } from "@/server/auth/context";
import { NotFoundError, ValidationError } from "@/server/errors";
import {
  createTask,
  deleteTask,
  restoreTask,
  setTaskCompleted,
  updateTask,
} from "@/server/services/task.service";
import { taskFromFormData } from "@/lib/validation/task";
import { logError } from "@/server/admin/errors";

export type TaskFormState =
  | { status: "idle" }
  | { status: "success"; at: number }
  | { status: "error"; message: string; fieldErrors?: Record<string, string> };

function toState(error: unknown): TaskFormState {
  if (error instanceof ValidationError) return { status: "error", message: "راجع الحقول.", fieldErrors: error.fieldErrors };
  if (error instanceof NotFoundError) return { status: "error", message: "المهمة مش موجودة." };
  logError({ source: "SERVER", message: `tasks action failed: ${error instanceof Error ? error.message : String(error)}`, error, path: "/tasks" });
  return { status: "error", message: "صار خطأ. حاول مرة ثانية." };
}

/** Quick add + full create form. */
export async function createTaskAction(_prev: TaskFormState, form: FormData): Promise<TaskFormState> {
  const ctx = await requireUserContext();
  try {
    await createTask(ctx, taskFromFormData(form));
  } catch (e) {
    return toState(e);
  }
  refresh();
  return { status: "success", at: Date.now() };
}

export async function updateTaskAction(id: string, _prev: TaskFormState, form: FormData): Promise<TaskFormState> {
  const ctx = await requireUserContext();
  try {
    await updateTask(ctx, id, taskFromFormData(form));
  } catch (e) {
    return toState(e);
  }
  refresh();
  return { status: "success", at: Date.now() };
}

export async function toggleTaskAction(id: string, completed: boolean): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  try {
    await setTaskCompleted(ctx, id, completed);
  } catch (e) {
    toState(e);
    return { ok: false };
  }
  refresh();
  return { ok: true };
}

export async function deleteTaskAction(id: string): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  try {
    await deleteTask(ctx, id);
  } catch (e) {
    toState(e);
    return { ok: false };
  }
  refresh();
  return { ok: true };
}

export async function restoreTaskAction(id: string): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  try {
    await restoreTask(ctx, id);
  } catch (e) {
    toState(e);
    return { ok: false };
  }
  refresh();
  return { ok: true };
}
