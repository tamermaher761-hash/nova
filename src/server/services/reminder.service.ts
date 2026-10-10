import "server-only";
import { z } from "zod";
import { db } from "@/server/db/client";
import { localToUtc, utcToLocalParts } from "@/lib/time";
import { logActivity } from "@/server/activity/log";
import { NotFoundError, ValidationError } from "@/server/errors";
import { syncReminderFollowUps } from "@/server/followups/planner";
import { clock, type ServiceContext } from "./context";

const ReminderInput = z.object({
  message: z.string().trim().min(1).max(300),
  at: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }),
});

export type ReminderDTO = { id: string; message: string; remindAt: string; local: { date: string; time: string }; status: string };

const toDTO = (r: { id: string; message: string; remindAt: Date; status: string }, tz: string): ReminderDTO => ({
  id: r.id,
  message: r.message,
  remindAt: r.remindAt.toISOString(),
  local: utcToLocalParts(r.remindAt, tz),
  status: r.status,
});

/** "ذكرني بعد أسبوع أتصل بخالي" → a Reminder + its CUSTOM_REMINDER follow-up. */
export async function createReminder(ctx: ServiceContext, input: unknown): Promise<ReminderDTO> {
  const parsed = ReminderInput.safeParse(input);
  if (!parsed.success) throw new ValidationError("Invalid reminder", { at: "التاريخ أو الوقت غير صحيح" });
  const conv = localToUtc(parsed.data.at.date, parsed.data.at.time, ctx.timezone);
  if (!conv.ok) throw new ValidationError("Invalid reminder time", { at: "الوقت غير صحيح" });
  if (conv.utc < clock(ctx)) throw new ValidationError("Reminder in the past", { at: "الوقت صار ماضي" });

  const r = await db.$transaction(async (tx) => {
    const created = await tx.reminder.create({
      data: { userId: ctx.userId, message: parsed.data.message, remindAt: conv.utc, source: ctx.actor === "AI" ? "AI_CHAT" : "MANUAL" },
    });
    await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action: "reminder.created", entityType: "REMINDER", entityId: created.id, summary: `تذكير: ${created.message}` });
    await syncReminderFollowUps(tx, created, clock(ctx));
    return created;
  });
  return toDTO(r, ctx.timezone);
}

export async function listActiveReminders(ctx: ServiceContext): Promise<ReminderDTO[]> {
  const rows = await db.reminder.findMany({ where: { userId: ctx.userId, status: "ACTIVE" }, orderBy: { remindAt: "asc" }, take: 50 });
  return rows.map((r) => toDTO(r, ctx.timezone));
}

export async function cancelReminder(ctx: ServiceContext, id: string): Promise<ReminderDTO> {
  const r = await db.$transaction(async (tx) => {
    const cur = await tx.reminder.findFirst({ where: { id, userId: ctx.userId, status: "ACTIVE" } });
    if (!cur) throw new NotFoundError("Reminder");
    const u = await tx.reminder.update({ where: { id }, data: { status: "CANCELLED" } });
    await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action: "reminder.cancelled", entityType: "REMINDER", entityId: id, summary: `ألغيت تذكير: ${cur.message}` });
    await syncReminderFollowUps(tx, u, clock(ctx));
    return u;
  });
  return toDTO(r, ctx.timezone);
}
