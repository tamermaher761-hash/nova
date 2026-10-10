import { z } from "zod";
import { IANAZone } from "luxon";

/** "HH:mm" ⇄ minutes since local midnight (how UserPreference stores times). */
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function hhmmToMinutes(value: string): number {
  if (!HHMM.test(value)) throw new Error(`Invalid time: ${value}`);
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

export function minutesToHhmm(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

const Time = z.string().regex(HHMM, "وقت غير صحيح").transform(hhmmToMinutes);

/** Shared by the Settings form (client) and the server action (authoritative). */
export const PreferencesSchema = z.object({
  timezone: z.string().refine((tz) => IANAZone.isValidZone(tz), "منطقة زمنية غير صحيحة"),
  quietHoursEnabled: z.boolean(),
  quietHoursStartMinute: Time,
  quietHoursEndMinute: Time,
  dailyBriefingEnabled: z.boolean(),
  dailyBriefingMinute: Time,
  maxProactivePerDay: z.coerce.number().int("رقم صحيح فقط").min(1, "الحد الأدنى 1").max(30, "الحد الأقصى 30"),
  confirmationMode: z.enum(["ALWAYS_ASK", "SMART", "MINIMAL"]),
});

export type PreferencesInput = z.output<typeof PreferencesSchema>;

/** FormData → plain object (checkboxes send "on" only when checked). */
export function preferencesFromFormData(form: FormData) {
  return {
    timezone: form.get("timezone"),
    quietHoursEnabled: form.get("quietHoursEnabled") === "on",
    quietHoursStartMinute: form.get("quietHoursStart"),
    quietHoursEndMinute: form.get("quietHoursEnd"),
    dailyBriefingEnabled: form.get("dailyBriefingEnabled") === "on",
    dailyBriefingMinute: form.get("dailyBriefingTime"),
    maxProactivePerDay: form.get("maxProactivePerDay"),
    confirmationMode: form.get("confirmationMode"),
  };
}
