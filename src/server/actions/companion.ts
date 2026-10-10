"use server";
import { refresh } from "next/cache";
import { requireUserContext } from "@/server/auth/context";
import { db } from "@/server/db/client";
import { clearLocationHistory, setLocationEnabled, setLocationHistory } from "@/server/companion/location";
import { setActivityEnabled } from "@/server/companion/activity";
import { billingStatus } from "@/server/billing/credits";

export async function setLocationEnabledAction(enabled: boolean) {
  const ctx = await requireUserContext();
  await setLocationEnabled(ctx.userId, enabled);
  refresh();
}

export async function setAutoMemoryAction(enabled: boolean) {
  const ctx = await requireUserContext();
  await db.userPreference.update({ where: { userId: ctx.userId }, data: { autoMemory: enabled } });
  refresh();
}

/** Forget the learned writing style (it re-learns from scratch). */
export async function resetStyleAction() {
  const ctx = await requireUserContext();
  await db.userPreference.update({ where: { userId: ctx.userId }, data: { styleProfile: null, styleUpdatedAt: null } });
  refresh();
}

export async function setLocationHistoryAction(enabled: boolean) {
  const ctx = await requireUserContext();
  await setLocationHistory(ctx.userId, enabled);
  refresh();
}

export async function clearLocationHistoryAction() {
  const ctx = await requireUserContext();
  await clearLocationHistory(ctx.userId);
  refresh();
}

/** Turning movement tracking ON is a Pro feature; turning it off is always allowed. */
export async function setActivityEnabledAction(enabled: boolean): Promise<{ ok: boolean; reason?: "pro_required" }> {
  const ctx = await requireUserContext();
  if (enabled && !(await billingStatus(ctx.userId, ctx.timezone)).activity) return { ok: false, reason: "pro_required" };
  await setActivityEnabled(ctx.userId, enabled);
  refresh();
  return { ok: true };
}
