import "server-only";
import { db } from "@/server/db/client";
import { env } from "@/lib/env";
import { assertValidTimezone } from "@/lib/time";
import type { PreferencesInput } from "@/lib/validation/preferences";
import { diff, logActivity } from "@/server/activity/log";

/** Called once per user by the auth `user.create.after` hook. Idempotent. */
export async function createDefaultPreferences(userId: string) {
  return db.userPreference.upsert({
    where: { userId },
    update: {},
    create: { userId, timezone: env.DEFAULT_TIMEZONE },
  });
}

export async function getPreferences(userId: string) {
  return (await db.userPreference.findUnique({ where: { userId } })) ?? createDefaultPreferences(userId);
}

export async function setTimezone(userId: string, timezone: string) {
  assertValidTimezone(timezone);
  return db.userPreference.upsert({
    where: { userId },
    update: { timezone },
    create: { userId, timezone },
  });
}

/** Updates settings + writes one Activity row with exactly what changed. */
export async function updatePreferences(userId: string, input: PreferencesInput) {
  const current = await getPreferences(userId);
  const changes = diff(current as unknown as Record<string, unknown>, input);
  if (Object.keys(changes).length === 0) return current;

  return db.$transaction(async (tx) => {
    const updated = await tx.userPreference.update({ where: { userId }, data: input });
    await logActivity(tx, {
      userId,
      actor: "USER",
      action: "preferences.updated",
      entityType: "PREFERENCE",
      entityId: updated.id,
      summary: "عدّلت الإعدادات",
      changes,
    });
    return updated;
  });
}
