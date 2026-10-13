import "server-only";
import { DateTime } from "luxon";
import type { ServiceContext } from "@/server/services/context";
import { findConflicts, previewEventTimes, type EventDTO } from "@/server/services/event.service";
import { findFreeSlots } from "@/server/planning/planner";

/** What the calendar tells the person about a time they picked: what it clashes with, and where it would fit instead. */
export type SlotCheck = {
  conflicts: { id: string; title: string; start: string; end: string | null; date: string }[];
  /** Free gaps (inside working hours, with a buffer around other events) as {date, start, end}. */
  alternatives: { date: string; start: string; end: string }[];
};

const brief = (e: EventDTO) => ({ id: e.id, title: e.title, start: e.start.time ?? "", end: e.end?.time ?? null, date: e.start.date });

export async function checkSlot(ctx: ServiceContext, o: { date: string; time: string | null; durationMinutes: number; ignoreId?: string }): Promise<SlotCheck> {
  if (!o.time) return { conflicts: [], alternatives: [] };
  let times;
  try {
    times = previewEventTimes(ctx, { title: "x", start: { date: o.date, time: o.time }, durationMinutes: Math.max(5, o.durationMinutes) });
  } catch {
    return { conflicts: [], alternatives: [] };
  }
  const clashes = await findConflicts(ctx, times.startAt, times.endAt, { ignoreId: o.ignoreId });
  if (!clashes.length) return { conflicts: [], alternatives: [] };

  // Where would it fit? The same day first; when that day is full, the next days.
  const alternatives: SlotCheck["alternatives"] = [];
  for (let i = 0; i < 4 && alternatives.length < 3; i++) {
    const date = DateTime.fromISO(o.date, { zone: ctx.timezone }).plus({ days: i }).toISODate()!;
    const { slots } = await findFreeSlots(ctx, date, Math.max(15, o.durationMinutes));
    for (const s of slots) {
      if (alternatives.length >= 3) break;
      // the gap may be longer than needed: offer the start of it
      alternatives.push({ date, start: s.start, end: s.end });
    }
  }
  return { conflicts: clashes.map(brief), alternatives };
}
