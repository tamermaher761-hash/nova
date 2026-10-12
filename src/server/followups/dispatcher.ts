import "server-only";
import { sendPush } from "@/server/push/push";
import { generateId } from "ai";
import { DateTime } from "luxon";
import { db } from "@/server/db/client";
import type { FollowUp, Prisma, UserPreference } from "@/generated/prisma/client";
import type { FollowUpKind } from "@/generated/prisma/enums";
import { isInQuietHours, localDayRange, shiftOutOfQuietHours } from "@/lib/time";
import { getMainConversation } from "@/server/services/conversation.service";
import { composeFollowUp } from "./compose";
import { assertTransition } from "./state-machine";
import { briefingText, buildBriefing } from "@/server/planning/planner";
import { logError } from "@/server/admin/errors";

/**
 * The proactive engine's heartbeat. Called every ~30s by the scheduler.
 * The DB is the queue: nothing lives in memory, so restarts lose nothing.
 */

const LEASE_MS = 5 * 60_000;
const RESPONSE_WINDOW_MS = 12 * 3600_000;
const RETRY_AFTER_MS = 6 * 3600_000;
/** While the user is actively chatting, non-critical proactive messages wait (nothing interrupts a conversation mid-flow). */
const CHAT_ACTIVE_MS = 30 * 60_000;
/** Time-critical kinds skip the daily budget and the min-gap rule. */
const CRITICAL: FollowUpKind[] = ["PRE_EVENT", "CUSTOM_REMINDER"];

type Stats = { sent: number; postponed: number; cancelled: number; expired: number; retried: number };

async function setStatus(
  fu: Pick<FollowUp, "id" | "status">,
  to: FollowUp["status"],
  data: Pick<Prisma.FollowUpUncheckedUpdateInput, "scheduledAt" | "resolvedAt" | "outcome" | "respondedAt"> = {},
) {
  assertTransition(fu.status, to);
  await db.followUp.update({ where: { id: fu.id }, data: { ...data, status: to, lockedAt: null, lockedBy: null } });
}

/** Plans today's (or tomorrow's) morning briefing for everyone who wants one. Idempotent. */
async function ensureDailyBriefings(now: Date, scope: { userId?: string }) {
  const prefsList = await db.userPreference.findMany({ where: { ...scope, dailyBriefingEnabled: true } });
  for (const p of prefsList) {
    const local = DateTime.fromJSDate(now, { zone: p.timezone });
    let at = local.startOf("day").plus({ minutes: p.dailyBriefingMinute });
    if (at.plus({ minutes: 1 }) < local) at = at.plus({ days: 1 });
    const dedupeKey = `briefing:${p.userId}:${at.toISODate()}`;
    if (await db.followUp.findUnique({ where: { dedupeKey }, select: { id: true } })) continue;
    await db.followUp
      .create({
        data: { userId: p.userId, kind: "DAILY_BRIEFING", scheduledAt: at.toUTC().toJSDate(), notAfter: at.plus({ hours: 3 }).toUTC().toJSDate(), dedupeKey },
      })
      .catch(() => undefined); // another worker created it first
  }
}

/** 1) Questions nobody answered → retry once later, or give up quietly. */
async function sweepNoResponse(now: Date, stats: Stats, scope: { userId?: string }) {
  const stale = await db.followUp.findMany({
    where: { ...scope, status: "SENT", expectsResponse: true, responseDeadline: { lt: now } },
    take: 200,
  });
  for (const fu of stale) {
    await setStatus(fu, "NO_RESPONSE");
    const retryAt = new Date(now.getTime() + RETRY_AFTER_MS);
    if (fu.attempts < fu.maxAttempts && (!fu.notAfter || retryAt < fu.notAfter)) {
      await setStatus({ ...fu, status: "NO_RESPONSE" }, "PENDING", { scheduledAt: retryAt });
      stats.retried++;
    } else {
      await setStatus({ ...fu, status: "NO_RESPONSE" }, "EXPIRED", { resolvedAt: now, outcome: "no_response" });
      stats.expired++;
    }
  }
}

/** Next acceptable send time for a non-critical message, or null if none before its deadline. */
function nextAllowed(at: Date, prefs: UserPreference): Date {
  return prefs.quietHoursEnabled ? shiftOutOfQuietHours(at, prefs.timezone, prefs.quietHoursStartMinute, prefs.quietHoursEndMinute) : at;
}

/** `onlyUserId` scopes a run to one user (tests / "process my queue now"). */
export async function processDueFollowUps(now = new Date(), workerId = "worker", onlyUserId?: string): Promise<Stats> {
  const scope = onlyUserId ? { userId: onlyUserId } : {};
  const stats: Stats = { sent: 0, postponed: 0, cancelled: 0, expired: 0, retried: 0 };

  // 0) Recover leases from a crashed worker.
  await db.followUp.updateMany({
    where: { ...scope, status: "PROCESSING", lockedAt: { lt: new Date(now.getTime() - LEASE_MS) } },
    data: { status: "PENDING", lockedAt: null, lockedBy: null },
  });
  await sweepNoResponse(now, stats, scope);
  await ensureDailyBriefings(now, scope);

  // 2) Claim due items atomically (status guard = no double send across workers).
  const due = await db.followUp.findMany({ where: { ...scope, status: "PENDING", scheduledAt: { lte: now } }, orderBy: { scheduledAt: "asc" }, take: 100, select: { id: true } });
  const claimed: string[] = [];
  for (const { id } of due) {
    const r = await db.followUp.updateMany({ where: { id, status: "PENDING" }, data: { status: "PROCESSING", lockedAt: now, lockedBy: workerId } });
    if (r.count) claimed.push(id);
  }
  if (!claimed.length) return stats;

  const items = await db.followUp.findMany({
    where: { id: { in: claimed } },
    include: { event: true, task: true, reminder: true, user: { select: { name: true } } },
    orderBy: { scheduledAt: "asc" },
  });

  // 3) Per user: validate → respect quiet hours / budget → send as one batch.
  const byUser = Map.groupBy(items, (f) => f.userId);
  for (const [userId, list] of byUser) {
    const prefs = (await db.userPreference.findUnique({ where: { userId } })) ?? (await db.userPreference.create({ data: { userId } }));
    const { start: dayStart } = localDayRange(prefs.timezone, now);
    const proactiveToday = await db.notification.count({ where: { userId, proactive: true, createdAt: { gte: dayStart }, status: { not: "SUPPRESSED" } } });
    const lastProactive = await db.notification.findFirst({ where: { userId, proactive: true }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    const lastUserMsg = await db.message.findFirst({ where: { userId, role: "USER", conversation: { incognito: false } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    const activeUntil = lastUserMsg && lastUserMsg.createdAt <= now ? new Date(lastUserMsg.createdAt.getTime() + CHAT_ACTIVE_MS) : null;
    const gapUntil = lastProactive ? new Date(lastProactive.createdAt.getTime() + prefs.minMinutesBetweenProactive * 60_000) : null;

    const toSend: typeof list = [];
    for (const fu of list) {
      // Source still valid?
      const hasSource = Boolean(fu.eventId || fu.taskId || fu.reminderId);
      const src = fu.event ?? fu.task ?? fu.reminder;
      const gone =
        (hasSource && !src) ||
        (fu.event && (fu.event.deletedAt || fu.event.status === "CANCELLED" || fu.event.scheduleVersion !== fu.sourceVersion)) ||
        (fu.task && (fu.task.deletedAt || fu.task.status === "COMPLETED" || fu.task.status === "CANCELLED")) ||
        (fu.reminder && fu.reminder.status !== "ACTIVE");
      if (gone) {
        await setStatus(fu, "CANCELLED", { resolvedAt: now, outcome: "source_changed" });
        stats.cancelled++;
        continue;
      }
      if (fu.notAfter && now >= fu.notAfter) {
        await setStatus(fu, "EXPIRED", { resolvedAt: now, outcome: "too_late" });
        stats.expired++;
        continue;
      }
      const critical = CRITICAL.includes(fu.kind);
      let postponeTo: Date | null = null;
      if (!critical) {
        if (prefs.quietHoursEnabled && isInQuietHours(now, prefs.timezone, prefs.quietHoursStartMinute, prefs.quietHoursEndMinute)) postponeTo = nextAllowed(now, prefs);
        else if (activeUntil && activeUntil > now) postponeTo = activeUntil;
        else if (proactiveToday >= prefs.maxProactivePerDay)
          postponeTo = nextAllowed(DateTime.fromJSDate(now, { zone: prefs.timezone }).plus({ days: 1 }).startOf("day").plus({ minutes: prefs.workdayStartMinute }).toUTC().toJSDate(), prefs);
        else if (gapUntil && gapUntil > now) postponeTo = gapUntil;
      }
      if (postponeTo) {
        if (fu.notAfter && postponeTo >= fu.notAfter) {
          await setStatus(fu, "EXPIRED", { resolvedAt: now, outcome: "suppressed" });
          stats.expired++;
        } else {
          await setStatus(fu, "PENDING", { scheduledAt: postponeTo });
          stats.postponed++;
        }
        continue;
      }
      toSend.push(fu);
    }
    if (!toSend.length) continue;

    // Deliver: one chat message per follow-up, ONE notification for the batch (coalescing).
    // Briefings are built from live data; an empty day isn't worth a notification.
    const texts: string[] = [];
    for (const fu of [...toSend]) {
      if (fu.kind !== "DAILY_BRIEFING") {
        texts.push(composeFollowUp(fu, prefs.timezone, now));
        continue;
      }
      const b = await buildBriefing({ userId, timezone: prefs.timezone, actor: "SYSTEM", now });
      if (!b.events.length && !b.tasksToday && !b.overdue) {
        toSend.splice(toSend.indexOf(fu), 1);
        await setStatus(fu, "RESOLVED", { resolvedAt: now, outcome: "nothing_to_report" });
        continue;
      }
      texts.push(briefingText(b, prefs.timezone, fu.user.name));
    }
    if (!toSend.length) continue;
    const conversation = await getMainConversation(userId);
    await db.$transaction(async (tx) => {
      for (const [i, fu] of toSend.entries()) {
        await tx.message.create({
          data: { id: generateId(), userId, conversationId: conversation.id, role: "SYSTEM", content: texts[i], parts: [{ type: "text", text: texts[i] }], followUpId: fu.id },
        });
        assertTransition(fu.status, fu.expectsResponse ? "SENT" : "RESOLVED");
        await tx.followUp.update({
          where: { id: fu.id },
          data: fu.expectsResponse
            ? { status: "SENT", sentAt: now, attempts: { increment: 1 }, lockedAt: null, lockedBy: null, responseDeadline: new Date(Math.min(now.getTime() + RESPONSE_WINDOW_MS, fu.notAfter?.getTime() ?? Infinity)) }
            : { status: "RESOLVED", sentAt: now, attempts: { increment: 1 }, lockedAt: null, lockedBy: null, resolvedAt: now, outcome: "delivered" },
        });
        if (fu.reminder) await tx.reminder.update({ where: { id: fu.reminder.id }, data: { status: "FIRED" } });
      }
      await tx.notification.create({
        data: {
          userId,
          channel: "IN_APP",
          status: "SENT",
          title: "Oplex",
          body: texts.join("\n"),
          url: "/chat",
          proactive: true,
          followUpId: toSend[0].id,
          sentAt: now,
          createdAt: now, // the engine's clock is the truth (the daily budget and min-gap rules read it back)
        },
      });
      await tx.conversation.update({ where: { id: conversation.id }, data: { updatedAt: now } });
    });
    // Phone / desktop push (outside the transaction; delivery failures never block the engine).
    await sendPush(userId, {
      title: toSend.length > 1 ? `Oplex · ${toSend.length} تذكيرات` : "Oplex",
      body: texts.join("\n"),
      url: "/chat",
      tag: `nova-${toSend[0].id}`,
    }).catch((e) => logError({ source: "SYSTEM", message: `push dispatcher failed: ${(e as Error)?.message ?? e}`, error: e, detail: { step: "push" } }));
    stats.sent += toSend.length;
  }
  return stats;
}

/** User answered a follow-up in chat (called by the AI tool). */
export async function resolveFollowUp(userId: string, id: string, outcome: string, now = new Date()) {
  const fu = await db.followUp.findFirst({ where: { id, userId } });
  if (!fu) return { ok: false as const };
  if (fu.status === "SENT" || fu.status === "NO_RESPONSE") {
    await setStatus(fu, "USER_RESPONDED", { respondedAt: now });
    await setStatus({ ...fu, status: "USER_RESPONDED" }, "RESOLVED", { resolvedAt: now, outcome });
  }
  return { ok: true as const };
}

/** Open questions Oplex is waiting on — injected into the agent's context. */
export async function awaitingFollowUps(userId: string) {
  return db.followUp.findMany({
    where: { userId, expectsResponse: true, status: { in: ["SENT", "NO_RESPONSE"] } },
    include: { event: true },
    orderBy: { sentAt: "desc" },
    take: 5,
  });
}
