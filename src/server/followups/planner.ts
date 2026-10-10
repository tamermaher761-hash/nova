import "server-only";
import { DateTime } from "luxon";
import type { Event, Prisma, Reminder, Task, UserPreference } from "@/generated/prisma/client";
import type { FollowUpKind } from "@/generated/prisma/enums";
import { shiftOutOfQuietHours } from "@/lib/time";

/**
 * Decides WHICH proactive messages an item needs and WHEN, and writes them as
 * FollowUp rows inside the caller's transaction. Re-running it is safe:
 * dedupe keys make it idempotent, and anything planned for an older version of
 * the item is cancelled ("superseded").
 */

type Tx = Prisma.TransactionClient;
type Plan = {
  kind: FollowUpKind;
  scheduledAt: Date;
  notAfter: Date | null;
  dedupeKey: string;
  expectsResponse?: boolean;
  maxAttempts?: number;
  payload?: Record<string, unknown>;
};

const HOUR = 3600_000;
const MIN = 60_000;

function offsets(prefs: UserPreference): number[] {
  const raw = prefs.eventReminderOffsets;
  return Array.isArray(raw) ? raw.filter((n): n is number => typeof n === "number" && n > 0) : [1440, 120];
}

/** Keep a time out of quiet hours; null if that pushes it past `deadline`. */
function respectQuiet(at: Date, deadline: Date, prefs: UserPreference): Date | null {
  if (!prefs.quietHoursEnabled) return at;
  const shifted = shiftOutOfQuietHours(at, prefs.timezone, prefs.quietHoursStartMinute, prefs.quietHoursEndMinute);
  return shifted < deadline ? shifted : null;
}

// ---------------------------------------------------------------------------
// Events: confirmation (T-3d) + reminders (T-1d, T-2h by default)
// ---------------------------------------------------------------------------

export function planForEvent(event: Event, prefs: UserPreference, now: Date): Plan[] {
  if (event.deletedAt || event.status === "CANCELLED" || event.status === "COMPLETED" || !event.followUpsEnabled) return [];
  const start = event.startAt;
  if (start <= now) return [];
  const key = (kind: string, n: number | string) => `event:${event.id}:v${event.scheduleVersion}:${kind}:${n}`;
  const plans: Plan[] = [];

  // 1) "Is it still on?" — only for things far enough ahead, and only once confirmed is unknown.
  const confirmOffset = prefs.confirmationOffsetMinutes * MIN;
  if (event.status !== "CONFIRMED" && start.getTime() - now.getTime() > confirmOffset * 0.5 + 12 * HOUR) {
    const ideal = new Date(Math.max(start.getTime() - confirmOffset, now.getTime() + 5 * MIN));
    const dayBefore = new Date(start.getTime() - 24 * HOUR);
    const at = respectQuiet(ideal, dayBefore, prefs);
    if (at)
      plans.push({ kind: "CONFIRMATION", scheduledAt: at, notAfter: dayBefore, dedupeKey: key("CONFIRMATION", prefs.confirmationOffsetMinutes), expectsResponse: true, maxAttempts: 2 });
  }

  // 2) Reminders.
  if (event.allDay) {
    // Evening before at 19:00 local.
    const eve = DateTime.fromJSDate(start, { zone: event.timezone }).minus({ days: 1 }).set({ hour: 19, minute: 0 }).toUTC().toJSDate();
    if (eve > now) plans.push({ kind: "REMINDER", scheduledAt: eve, notAfter: start, dedupeKey: key("REMINDER", "eve") });
    return plans;
  }
  for (const off of offsets(prefs)) {
    const ideal = new Date(start.getTime() - off * MIN);
    if (ideal <= now) continue;
    const at = respectQuiet(ideal, start, prefs);
    if (!at) continue;
    plans.push({ kind: off >= 360 ? "REMINDER" : "PRE_EVENT", scheduledAt: at, notAfter: start, dedupeKey: key(off >= 360 ? "REMINDER" : "PRE_EVENT", off) });
  }
  return plans;
}

// ---------------------------------------------------------------------------
// Tasks: one nudge on the due day
// ---------------------------------------------------------------------------

export function planForTask(task: Task, prefs: UserPreference, now: Date): Plan[] {
  if (task.deletedAt || !task.dueAt || task.status === "COMPLETED" || task.status === "CANCELLED") return [];
  const key = `task:${task.id}:${task.dueAt.getTime()}:TASK_DUE`;
  let ideal: Date;
  let notAfter: Date;
  if (task.dueHasTime) {
    ideal = new Date(task.dueAt.getTime() - 60 * MIN);
    notAfter = task.dueAt;
  } else {
    // Morning of the due day (workday start), deadline = end of that day.
    ideal = DateTime.fromJSDate(task.dueAt, { zone: prefs.timezone }).startOf("day").plus({ minutes: prefs.workdayStartMinute }).toUTC().toJSDate();
    notAfter = task.dueAt;
  }
  if (ideal <= now) ideal = new Date(now.getTime() + 5 * MIN);
  if (ideal >= notAfter) return [];
  const at = respectQuiet(ideal, notAfter, prefs);
  return at ? [{ kind: "TASK_DUE", scheduledAt: at, notAfter, dedupeKey: key }] : [];
}

// ---------------------------------------------------------------------------
// Explicit reminders ("ذكرني بعد أسبوع…") — fire exactly when asked
// ---------------------------------------------------------------------------

export function planForReminder(r: Reminder, now: Date): Plan[] {
  if (r.status !== "ACTIVE" || r.remindAt <= new Date(now.getTime() - 5 * MIN)) return [];
  return [{ kind: "CUSTOM_REMINDER", scheduledAt: r.remindAt, notAfter: new Date(r.remindAt.getTime() + 24 * HOUR), dedupeKey: `reminder:${r.id}:${r.remindAt.getTime()}` }];
}

// ---------------------------------------------------------------------------
// Sync: write the plan, cancel what no longer applies
// ---------------------------------------------------------------------------

type Source = { eventId?: string; taskId?: string; reminderId?: string };

async function sync(tx: Tx, userId: string, source: Source, plans: Plan[], sourceVersion: number, now: Date) {
  const where = { userId, ...source };
  const keep = new Set(plans.map((p) => p.dedupeKey));

  // Anything still waiting that isn't in the new plan is obsolete.
  await tx.followUp.updateMany({
    where: { ...where, status: { in: ["PENDING", "NO_RESPONSE"] }, dedupeKey: { notIn: [...keep] } },
    data: { status: "CANCELLED", outcome: "superseded", resolvedAt: now },
  });
  // A question already sent about an old version is answered by the change itself.
  await tx.followUp.updateMany({
    where: { ...where, status: "SENT", dedupeKey: { notIn: [...keep] } },
    data: { status: "RESOLVED", outcome: "superseded", resolvedAt: now },
  });

  const existing = new Set(
    (await tx.followUp.findMany({ where: { dedupeKey: { in: [...keep] } }, select: { dedupeKey: true } })).map((f) => f.dedupeKey),
  );
  for (const p of plans) {
    if (existing.has(p.dedupeKey)) continue;
    await tx.followUp.create({
      data: {
        userId,
        ...source,
        kind: p.kind,
        scheduledAt: p.scheduledAt,
        notAfter: p.notAfter,
        sourceVersion,
        expectsResponse: p.expectsResponse ?? false,
        maxAttempts: p.maxAttempts ?? 1,
        dedupeKey: p.dedupeKey,
        payload: (p.payload ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  }
}

async function prefsFor(tx: Tx, userId: string) {
  return (await tx.userPreference.findUnique({ where: { userId } })) ?? tx.userPreference.create({ data: { userId } });
}

export async function syncEventFollowUps(tx: Tx, event: Event, now: Date) {
  const prefs = await prefsFor(tx, event.userId);
  await sync(tx, event.userId, { eventId: event.id }, planForEvent(event, prefs, now), event.scheduleVersion, now);
}

export async function syncTaskFollowUps(tx: Tx, task: Task, now: Date) {
  const prefs = await prefsFor(tx, task.userId);
  await sync(tx, task.userId, { taskId: task.id }, planForTask(task, prefs, now), 1, now);
}

export async function syncReminderFollowUps(tx: Tx, reminder: Reminder, now: Date) {
  await sync(tx, reminder.userId, { reminderId: reminder.id }, planForReminder(reminder, now), 1, now);
}

/** User confirmed the event ("yes, still on") → close the open question. */
export async function resolveEventConfirmation(tx: Tx, userId: string, eventId: string, now: Date) {
  await tx.followUp.updateMany({
    where: { userId, eventId, kind: "CONFIRMATION", status: { in: ["PENDING", "SENT", "NO_RESPONSE"] } },
    data: { status: "RESOLVED", outcome: "confirmed", respondedAt: now, resolvedAt: now },
  });
}
