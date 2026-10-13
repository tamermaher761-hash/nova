import { z } from "zod";
import { PRIORITIES } from "./task";
import { WEEKDAYS } from "@/lib/recurrence";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Local wall-clock moment. time = null → all-day. */
export const LocalMoment = z.object({
  date: z.string().regex(DATE, "تاريخ غير صحيح"),
  time: z.string().regex(TIME, "وقت غير صحيح").nullable(),
});

/** «Every week on Sun and Thu until…»: see lib/recurrence.ts. */
export const RepeatSchema = z.object({
  freq: z.enum(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]),
  interval: z.coerce.number().int().min(1).max(99).default(1),
  byDay: z.array(z.enum(WEEKDAYS)).max(7).optional(),
  count: z.coerce.number().int().min(1).max(1000).optional(),
  until: z.string().regex(DATE, "تاريخ غير صحيح").optional(),
});
export type RepeatInput = z.input<typeof RepeatSchema>;

export const EVENT_STATUSES = ["SCHEDULED", "CONFIRMED", "CANCELLED", "COMPLETED"] as const;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

const EventFields = z.object({
  title: z.string().trim().min(1, "العنوان مطلوب").max(200),
  start: LocalMoment,
  // Either an explicit end or a duration. Neither → 60 min (timed) / whole day (all-day).
  end: LocalMoment.nullable(),
  durationMinutes: z.coerce.number().int().min(5).max(7 * 24 * 60).nullable(),
  location: optionalText(200),
  description: optionalText(2000),
  category: optionalText(40),
  priority: z.enum(PRIORITIES),
  /** Repeats. On update: changes the rule of the whole series. null = does not repeat. */
  repeat: RepeatSchema.nullable().optional(),
  /** Minutes before the start to remind (e.g. [1440, 60]); [] = none; null = the default. */
  reminderOffsets: z.array(z.coerce.number().int().min(0).max(60 * 24 * 30)).max(6).nullable().optional(),
});

export const EventCreateSchema = EventFields.extend({
  end: EventFields.shape.end.default(null),
  durationMinutes: EventFields.shape.durationMinutes.default(null),
  priority: EventFields.shape.priority.default("MEDIUM"),
});

export const EventUpdateSchema = EventFields.partial().extend({
  status: z.enum(EVENT_STATUSES).optional(),
});

export type EventCreateInput = z.input<typeof EventCreateSchema>;
export type EventUpdateInput = z.input<typeof EventUpdateSchema>;
