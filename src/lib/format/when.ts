import { DateTime } from "luxon";
import type { Locale } from "@/lib/i18n/locales";
import { makeT, type T } from "@/lib/i18n/translate";

const same: T = makeT("ar");

export type Card = {
  kind: "event" | "task" | "reminder" | "memory" | "goal";
  progress?: number; // goals: 0–100
  steps?: string[]; // goals: milestone titles
  verb: string; // "أضفت" | "عدّلت" …
  title: string;
  date?: string | null; // local YYYY-MM-DD
  time?: string | null; // local HH:mm
  meta?: string[]; // extra small chips (place, priority, duration)
};

/** Pretty parts for a local date/time: { rel: "بكرا", full: "الأحد 11 أكتوبر", time: "2:00 م" }. Pure + client-safe. */
export function formatWhen(date: string, time: string | null | undefined, todayLocal: string, loc: Locale = "ar", t: T = same) {
  const d = DateTime.fromISO(date).setLocale(loc);
  const diff = Math.round(d.diff(DateTime.fromISO(todayLocal), "days").days);
  const rel = diff === 0 ? t("اليوم") : diff === 1 ? t("بكرا") : diff === 2 ? t("بعد بكرا") : diff === -1 ? t("مبارح") : null;
  const sameYear = d.year === DateTime.fromISO(todayLocal).year;
  return {
    rel,
    full: d.toFormat(sameYear ? "cccc d LLLL" : "cccc d LLLL yyyy"),
    time: time ? DateTime.fromISO(`${date}T${time}`).setLocale(loc).toFormat("h:mm a") : null,
  };
}
