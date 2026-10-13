import { DateTime } from "luxon";
import type { Event, FollowUp, Reminder, Task } from "@/generated/prisma/client";

/**
 * Proactive message text. Deterministic templates (not the LLM): reliable,
 * instant, free, and never "creative" with the user's real data.
 */
type WithSource = FollowUp & { event: Event | null; task: Task | null; reminder: Reminder | null };

function relDay(at: Date, tz: string, now: Date): string {
  const d = DateTime.fromJSDate(at, { zone: tz }).startOf("day");
  const today = DateTime.fromJSDate(now, { zone: tz }).startOf("day");
  const diff = Math.round(d.diff(today, "days").days);
  if (diff === 0) return "اليوم";
  if (diff === 1) return "بكرا";
  return `يوم ${d.setLocale("ar").toFormat("cccc d/L")}`;
}

const timeOf = (at: Date, tz: string) => DateTime.fromJSDate(at, { zone: tz }).setLocale("ar").toFormat("h:mm a");

function inHuman(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min} دقيقة`;
  const h = Math.round(min / 60);
  return h === 1 ? "ساعة" : h === 2 ? "ساعتين" : `${h} ساعات`;
}

export function composeFollowUp(fu: WithSource, tz: string, now: Date): string {
  const retry = fu.attempts > 0;
  if (fu.event) {
    const e = fu.event;
    const occ = (fu.payload as { occurrence?: string } | null)?.occurrence;
    const startAt = occ ? new Date(occ) : e.startAt; // a repeating event: the occurrence this message is about
    const when = e.allDay ? relDay(startAt, tz, now) : `${relDay(startAt, tz, now)} الساعة ${timeOf(startAt, tz)}`;
    switch (fu.kind) {
      case "CONFIRMATION":
        return retry
          ? `🔔 لسا ما أكدتلي: ${e.title} — ${when}. هل لسا قائم؟`
          : `🔔 عندك ${e.title} ${when}. هل الموعد ما زال قائم ولا تغيّر؟`;
      case "PRE_EVENT":
        return `⏰ ${e.title} بعد ${inHuman(startAt.getTime() - now.getTime())} (${timeOf(startAt, tz)})${e.location ? ` — ${e.location}` : ""}`;
      default:
        return `📅 تذكير: ${when} عندك ${e.title}${e.location ? ` — ${e.location}` : ""}`;
    }
  }
  if (fu.task) {
    const t = fu.task;
    const due = t.dueAt && t.dueHasTime ? ` (لازم تخلص قبل ${timeOf(t.dueAt, tz)})` : "";
    return `📝 لا تنسى اليوم: ${t.title}${due}`;
  }
  if (fu.reminder) return `⏰ ذكّرتني: ${fu.reminder.message}`;
  return "🔔 تذكير من Oplex";
}
