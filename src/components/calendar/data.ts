import "server-only";
import { DateTime } from "luxon";
import type { ServiceContext } from "@/server/services/context";
import { listEvents, type EventDTO } from "@/server/services/event.service";
import { listTasks } from "@/server/services/task.service";
import { listActiveReminders } from "@/server/services/reminder.service";
import { endOfLocalDayUtc, localToUtc } from "@/lib/time";

export type Tone = "event" | "important" | "task" | "overdue" | "reminder";
export type CalItem = {
  key: string;
  kind: "event" | "task" | "reminder";
  tone: Tone;
  title: string;
  /** minutes from local midnight; null = all-day / no time */
  start: number | null;
  end: number | null;
  location?: string | null;
  /** For events: the whole record (the page opens it in the editor and moves it by drag and drop). */
  event?: EventDTO;
};
export type DayData = { timed: CalItem[]; untimed: CalItem[] };

const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Everything on the user's calendar between two local dates (inclusive), bucketed by local day. */
export async function loadCalendar(ctx: ServiceContext, first: DateTime, last: DateTime) {
  const from = localToUtc(first.toISODate()!, null, ctx.timezone);
  const to = endOfLocalDayUtc(last.toISODate()!, ctx.timezone);
  if (!from.ok || !to) throw new Error("bad range");
  const [evs, tasks, rems] = await Promise.all([listEvents(ctx, { from: from.utc, to }), listTasks(ctx, "all"), listActiveReminders(ctx)]);

  const days = new Map<string, DayData>();
  const add = (day: string, it: CalItem) => {
    const d = days.get(day) ?? { timed: [], untimed: [] };
    (it.start === null ? d.untimed : d.timed).push(it);
    days.set(day, d);
  };
  const lastIso = last.toISODate()!;

  for (const e of evs) {
    const tone: Tone = e.priority === "HIGH" || e.priority === "URGENT" ? "important" : "event";
    const endDate = e.end?.date ?? e.start.date;
    for (let d = DateTime.fromISO(e.start.date); d.toISODate()! <= endDate && d.toISODate()! <= lastIso; d = d.plus({ days: 1 })) {
      const iso = d.toISODate()!;
      const isFirst = iso === e.start.date;
      const isLast = iso === endDate;
      if (e.allDay || !e.start.time) {
        add(iso, { key: `e${e.id}${e.startAt}${iso}`, kind: "event", tone, title: e.title, start: null, end: null, location: e.location, event: e });
        continue;
      }
      const s = isFirst ? mins(e.start.time) : 0;
      const en = isLast && e.end?.time ? mins(e.end.time) : isLast ? s + 60 : 24 * 60;
      add(iso, { key: `e${e.id}${e.startAt}${iso}`, kind: "event", tone, title: e.title, start: s, end: Math.max(en, s + 15), location: e.location, event: e });
    }
  }
  for (const t of tasks) {
    if (!t.dueLocal) continue;
    const tone: Tone = t.effectiveStatus === "OVERDUE" ? "overdue" : "task";
    const s = t.dueLocal.time ? mins(t.dueLocal.time) : null;
    add(t.dueLocal.date, { key: `t${t.id}`, kind: "task", tone, title: t.title, start: s, end: s === null ? null : s + (t.estimatedMinutes ?? 30) });
  }
  for (const r of rems) {
    const s = mins(r.local.time);
    add(r.local.date, { key: `r${r.id}`, kind: "reminder", tone: "reminder", title: r.message, start: s, end: s + 20 });
  }
  for (const d of days.values()) {
    d.timed.sort((a, b) => a.start! - b.start! || b.end! - a.end!);
    d.untimed.sort((a, b) => a.kind.localeCompare(b.kind));
  }
  return days;
}

/** Side-by-side columns for overlapping blocks (classic calendar layout). */
export function layoutColumns(items: CalItem[]) {
  const out: { item: CalItem; col: number; cols: number }[] = [];
  let cluster: { item: CalItem; col: number }[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const cols = Math.max(1, ...cluster.map((c) => c.col + 1));
    for (const c of cluster) out.push({ ...c, cols });
    cluster = [];
  };
  for (const it of items) {
    if (it.start! >= clusterEnd) flush();
    const used = new Set(cluster.filter((c) => c.item.end! > it.start!).map((c) => c.col));
    let col = 0;
    while (used.has(col)) col++;
    cluster.push({ item: it, col });
    clusterEnd = Math.max(clusterEnd, it.end!);
  }
  flush();
  return out;
}
