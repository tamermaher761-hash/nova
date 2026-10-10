import { z } from "zod";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export const TASK_STATUSES = ["TODO", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const;

/**
 * Due date is LOCAL (user's timezone) — the service converts to UTC.
 * Same shape the AI tools will use later: { date: "2026-10-11", time: "17:00" | null }.
 */
export const DueSchema = z
  .object({
    date: z.string().regex(DATE, "تاريخ غير صحيح"),
    time: z.string().regex(TIME, "وقت غير صحيح").nullable(),
  })
  .nullable();

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

// Base fields WITHOUT defaults. Defaults live only on create — on update an
// omitted field must mean "unchanged", never "reset to default".
const TaskFields = z.object({
  title: z.string().trim().min(1, "العنوان مطلوب").max(200, "العنوان طويل جدًا"),
  description: optionalText(2000),
  priority: z.enum(PRIORITIES),
  due: DueSchema,
  estimatedMinutes: z.coerce.number().int().min(1).max(24 * 60).nullable(),
  category: optionalText(40),
  tags: z.array(z.string().trim().min(1).max(30)).max(10),
});

export const TaskCreateSchema = TaskFields.extend({
  priority: TaskFields.shape.priority.default("MEDIUM"),
  due: DueSchema.default(null),
  estimatedMinutes: TaskFields.shape.estimatedMinutes.default(null),
  tags: TaskFields.shape.tags.default([]),
});

export const TaskUpdateSchema = TaskFields.partial().extend({
  status: z.enum(TASK_STATUSES).optional(),
});

export type TaskCreateInput = z.input<typeof TaskCreateSchema>;
export type TaskUpdateInput = z.input<typeof TaskUpdateSchema>;

export const TASK_VIEWS = ["today", "upcoming", "all", "completed"] as const;
export type TaskView = (typeof TASK_VIEWS)[number];

/** Turns a form's flat fields into the schema shape. */
export function taskFromFormData(form: FormData) {
  const date = String(form.get("dueDate") ?? "");
  const time = String(form.get("dueTime") ?? "");
  const est = String(form.get("estimatedMinutes") ?? "");
  return {
    title: form.get("title"),
    description: form.get("description") ?? undefined,
    priority: form.get("priority") || undefined,
    due: date ? { date, time: time || null } : null,
    estimatedMinutes: est ? est : null,
    category: form.get("category") ?? undefined,
  };
}
