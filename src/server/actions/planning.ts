"use server";
import { refresh } from "next/cache";
import { requireUserContext } from "@/server/auth/context";
import { whatNow } from "@/server/planning/planner";
import { finishFocus, startFocus } from "@/server/services/focus.service";
import { deleteMemory, updateMemory } from "@/server/services/memory.service";

export type WhatNowResult = {
  outsideWorkingHours: boolean;
  availableMinutes: number;
  busyWith: string | null;
  nextEvent: { title: string; startAt: string } | null;
  suggestions: { id: string; title: string; minutes: number; fits: boolean; reasons: string[] }[];
};

/** "شو أعمل هلق؟" — deterministic, instant, based only on the user's data. */
export async function whatNowAction(): Promise<WhatNowResult> {
  const ctx = await requireUserContext();
  const r = await whatNow(ctx);
  return {
    outsideWorkingHours: r.outsideWorkingHours,
    availableMinutes: r.availableMinutes,
    busyWith: r.currentEvent?.title ?? null,
    nextEvent: r.nextEvent ? { title: r.nextEvent.title, startAt: r.nextEvent.startAt } : null,
    suggestions: r.suggestions.map((s) => ({ id: s.task.id, title: s.task.title, minutes: s.minutes, fits: s.fits, reasons: s.reasons })),
  };
}

export async function startFocusAction(taskId: string | null, minutes: number) {
  const ctx = await requireUserContext();
  await startFocus(ctx, { taskId, minutes });
  refresh();
}

export async function finishFocusAction(id: string, taskDone: boolean) {
  const ctx = await requireUserContext();
  await finishFocus(ctx, id, { taskDone });
  refresh();
}

export async function updateMemoryAction(id: string, content: string) {
  const ctx = await requireUserContext();
  await updateMemory(ctx, id, content);
  refresh();
}

export async function deleteMemoryAction(id: string) {
  const ctx = await requireUserContext();
  await deleteMemory(ctx, id);
  refresh();
}
