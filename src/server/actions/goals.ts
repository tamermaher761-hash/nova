"use server";
import { refresh } from "next/cache";
import { requireUserContext } from "@/server/auth/context";
import { setGoalStatus, setMilestoneDone } from "@/server/services/goal.service";
import { setTaskCompleted } from "@/server/services/task.service";

export async function toggleMilestoneAction(id: string, done: boolean) {
  const ctx = await requireUserContext();
  const g = await setMilestoneDone(ctx, id, done);
  refresh();
  return g.progress;
}

export async function toggleGoalTaskAction(id: string, done: boolean) {
  const ctx = await requireUserContext();
  await setTaskCompleted(ctx, id, done);
  refresh();
}

export async function setGoalStatusAction(id: string, status: "ACTIVE" | "PAUSED" | "COMPLETED") {
  const ctx = await requireUserContext();
  await setGoalStatus(ctx, id, status);
  refresh();
}
