"use server";
import { refresh } from "next/cache";
import { requireUserContext } from "@/server/auth/context";
import { NotFoundError, ValidationError } from "@/server/errors";
import { throttle } from "@/server/security/shield";
import { createEvent, deleteEvent, restoreEvent, updateEvent, type EventDTO, type Scope } from "@/server/services/event.service";
import { checkSlot, type SlotCheck } from "@/server/calendar/smart";
import { quickAddEvent, type QuickAddResult } from "@/server/calendar/quick-add";
import type { RepeatInput } from "@/lib/validation/event";
import { logError } from "@/server/admin/errors";
import { importIcs, type ImportResult } from "@/server/calendar/import";
import { createIngestToken, revokeIngestToken } from "@/server/expenses/ingest";

/** What the event dialog sends. `repeat` / `reminderOffsets` change the whole series when editing one. */
export type EventForm = {
  id?: string;
  scope?: Scope;
  title: string;
  date: string;
  time: string | null;
  endTime: string | null;
  endDate?: string | null;
  durationMinutes?: number | null;
  location: string;
  description: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  repeat?: RepeatInput | null;
  reminderOffsets?: number[] | null;
};

export type SaveResult = ({ ok: true; event: EventDTO } & SlotCheck) | { ok: false; error: string };

function failure(e: unknown): { ok: false; error: string } {
  if (e instanceof ValidationError) return { ok: false, error: Object.values(e.fieldErrors ?? {})[0] ?? "راجع الحقول." };
  if (e instanceof NotFoundError) return { ok: false, error: "الموعد مش موجود (يمكن انحذف)." };
  logError({ source: "SERVER", message: `calendar action failed: ${e instanceof Error ? e.message : String(e)}`, error: e, path: "/calendar" });
  return { ok: false, error: "صار خطأ. جرّب كمان مرة." };
}

export async function saveEventAction(f: EventForm): Promise<SaveResult> {
  const ctx = await requireUserContext();
  try {
    const input = {
      title: f.title,
      start: { date: f.date, time: f.time },
      end: f.time && f.endTime ? { date: f.endDate || f.date, time: f.endTime } : !f.time && f.endDate && f.endDate !== f.date ? { date: f.endDate, time: null } : null,
      durationMinutes: f.time && !f.endTime ? (f.durationMinutes ?? null) : null,
      location: f.location,
      description: f.description,
      priority: f.priority,
      repeat: f.repeat ?? null,
      reminderOffsets: f.reminderOffsets ?? null,
    };
    const event = f.id ? await updateEvent(ctx, f.id, input, f.scope) : await createEvent(ctx, input);
    const minutes = event.endAt ? Math.round((new Date(event.endAt).getTime() - new Date(event.startAt).getTime()) / 60_000) : 60;
    const slot = await checkSlot(ctx, { date: event.start.date, time: event.start.time, durationMinutes: minutes, ignoreId: event.seriesId ?? event.id });
    refresh();
    return { ok: true, event, ...slot };
  } catch (e) {
    return failure(e);
  }
}

export async function deleteEventAction(id: string, scope?: Scope): Promise<{ ok: true; canUndo: boolean } | { ok: false; error: string }> {
  const ctx = await requireUserContext();
  try {
    await deleteEvent(ctx, id, scope);
    refresh();
    return { ok: true, canUndo: !scope || scope.mode === "all" }; // a single day / «from here on» is undone by editing, not here
  } catch (e) {
    return failure(e);
  }
}

export async function restoreEventAction(id: string): Promise<{ ok: boolean }> {
  const ctx = await requireUserContext();
  try {
    await restoreEvent(ctx, id);
    refresh();
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/** Drag-and-drop: the event (or one occurrence of a series) goes to a new day / time, or gets a new length. */
export async function moveEventAction(m: { id: string; occurrenceDate?: string; date: string; time: string; durationMinutes?: number }): Promise<SaveResult> {
  const ctx = await requireUserContext();
  try {
    const event = await updateEvent(ctx, m.id, { start: { date: m.date, time: m.time }, ...(m.durationMinutes ? { durationMinutes: m.durationMinutes } : {}) }, m.occurrenceDate ? { mode: "this", date: m.occurrenceDate } : undefined);
    const minutes = event.endAt ? Math.round((new Date(event.endAt).getTime() - new Date(event.startAt).getTime()) / 60_000) : 60;
    const slot = await checkSlot(ctx, { date: event.start.date, time: event.start.time, durationMinutes: minutes, ignoreId: event.seriesId ?? event.id });
    refresh();
    return { ok: true, event, ...slot };
  } catch (e) {
    return failure(e);
  }
}

/** Live check while the dialog is open: what does this time clash with, and where would it fit. */
export async function checkSlotAction(o: { date: string; time: string | null; durationMinutes: number; ignoreId?: string }): Promise<SlotCheck> {
  const ctx = await requireUserContext();
  if (!(await throttle(`slot:${ctx.userId}`, 600, 3600_000)).ok) return { conflicts: [], alternatives: [] };
  return checkSlot(ctx, o).catch(() => ({ conflicts: [], alternatives: [] }));
}

/** «محاضرة فيزياء كل أحد الساعة 10»: one sentence into one event. */
export async function quickAddEventAction(text: string): Promise<QuickAddResult> {
  const ctx = await requireUserContext();
  if (!(await throttle(`quick-add:${ctx.userId}`, 60, 3600_000)).ok) return { status: "error", message: "كثير طلبات. جرّب بعد شوي." };
  try {
    const r = await quickAddEvent(ctx, text);
    if (r.status === "created") refresh();
    return r;
  } catch (e) {
    const f = failure(e);
    return { status: "error", message: f.error };
  }
}

/** Sync: a private address Google / Apple / Outlook subscribe to. The secret is shown once; only its hash is kept. */
export async function createCalendarFeedAction(): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const ctx = await requireUserContext();
  try {
    const t = await createIngestToken(ctx.userId, "Calendar", "calendar");
    refresh();
    return { ok: true, token: t.token };
  } catch (e) {
    return failure(e);
  }
}

export async function revokeCalendarFeedAction(id: string) {
  const ctx = await requireUserContext();
  await revokeIngestToken(ctx.userId, id);
  refresh();
}

/** Import an .ics file (from Google Calendar, Apple Calendar, Outlook…). */
export async function importIcsAction(form: FormData): Promise<{ ok: true; result: ImportResult } | { ok: false; error: string }> {
  const ctx = await requireUserContext();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "اختار ملف .ics." };
  if (file.size > 1_500_000) return { ok: false, error: "الملف كبير كثير (أكثر من 1.5 ميجا)." };
  if (!(await throttle(`ics-import:${ctx.userId}`, 10, 3600_000)).ok) return { ok: false, error: "كثير محاولات. جرّب بعد شوي." };
  const text = await file.text();
  if (!/BEGIN:VCALENDAR/i.test(text)) return { ok: false, error: "هاد مش ملف تقويم (.ics) صحيح." };
  try {
    const result = await importIcs(ctx, text);
    refresh();
    return { ok: true, result };
  } catch (e) {
    return failure(e);
  }
}
