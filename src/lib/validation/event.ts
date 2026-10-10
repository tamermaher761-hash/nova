import { z } from "zod";
import { PRIORITIES } from "./task";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Local wall-clock moment. time = null → all-day. */
export const LocalMoment = z.object({
  date: z.string().regex(DATE, "تاريخ غير صحيح"),
  time: z.string().regex(TIME, "وقت غير صحيح").nullable(),
});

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
