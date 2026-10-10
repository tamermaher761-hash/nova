import { DateTime } from "luxon";
import type { Locale } from "@/lib/i18n/locales";
import { makeT, type T } from "@/lib/i18n/translate";

const same: T = makeT("ar");

/**
 * Human label for a task deadline, relative to the user's local "today".
 * Pure + client-safe: inputs are local date strings, no timezone math here.
 */
export function formatDue(due: { date: string; time: string | null }, todayLocal: string, loc: Locale = "ar", t: T = same): string {
  const d = DateTime.fromISO(due.date).setLocale(loc);
  const today = DateTime.fromISO(todayLocal);
  const diff = Math.round(d.diff(today, "days").days);

  const day =
    diff === 0 ? t("اليوم")
    : diff === 1 ? t("بكرا")
    : diff === -1 ? t("مبارح")
    : diff > 1 && diff < 7 ? d.toFormat("cccc")
    : d.year === today.year ? d.toFormat("d LLLL")
    : d.toFormat("d LLLL yyyy");

  if (!due.time) return day;
  const clock = DateTime.fromISO(`${due.date}T${due.time}`).setLocale(loc).toFormat("h:mm a");
  return `${day} ${clock}`;
}

export function formatMinutes(min: number, t: T = same): string {
  if (min < 60) return t("{n} د", { n: min });
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? t("{h} س {m} د", { h, m }) : t("{h} س", { h });
}
