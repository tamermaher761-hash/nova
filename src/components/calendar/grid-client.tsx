"use client";

import { useRef, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { moveEventAction } from "@/server/actions/calendar";
import type { EventDTO } from "@/server/services/event.service";
import { useT } from "@/lib/i18n/client";
import { useCalendar } from "./calendar-client";

const SNAP = 15; // minutes
const fromMin = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** The empty part of a day column: a click on it starts a new event at that time (half-hour steps). */
export function SlotLayer({ date, startHour, hourPx }: { date: string; startHour: number; hourPx: number }) {
  const t = useT();
  const cal = useCalendar();
  return (
    <div
      data-date={date}
      role="button"
      tabIndex={-1}
      aria-label={t("موعد جديد")}
      className="absolute inset-0 cursor-cell"
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const minutes = startHour * 60 + Math.floor(((e.clientY - rect.top) / hourPx) * 2) * 30;
        cal.create(date, fromMin(Math.max(0, Math.min(minutes, 23 * 60 + 30))));
      }}
    />
  );
}

/**
 * An event block in the time grid. Click = edit. Drag = move to another time or day (15-minute steps); drag the bottom edge = change
 * the length. On a phone, press and hold first (so scrolling still works). A repeating event moves ONE occurrence.
 */
export function EventBlock({
  event,
  top,
  height,
  col,
  cols,
  hourPx,
  startMin,
  durationMin,
  className,
  children,
}: {
  event: EventDTO;
  top: number;
  height: number;
  col: number;
  cols: number;
  hourPx: number;
  /** minutes from midnight of this block's start */
  startMin: number;
  durationMin: number;
  className: string;
  children: ReactNode;
}) {
  const t = useT();
  const cal = useCalendar();
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setShift] = useState<{ x: number; y: number; label: string; h: number; sig: string } | null>(null);
  const sig = `${top}|${height}|${event.start.date}`;
  const shift = drag && drag.sig === sig ? drag : null; // a temporary position disappears by itself once the page brings the real one
  const moved = useRef(false);
  const movable = !event.allDay && event.start.date === (event.end?.date ?? event.start.date) && event.status !== "CANCELLED";

  const begin = (e: React.PointerEvent, kind: "move" | "resize") => {
    if (e.button !== 0 || !movable) return;
    e.stopPropagation();
    const el = ref.current!;
    const startX = e.clientX;
    const startY = e.clientY;
    const touch = e.pointerType === "touch";
    let armed = !touch; // a finger has to hold first
    let dragging = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (touch)
      timer = setTimeout(() => {
        armed = true;
        navigator.vibrate?.(12);
      }, 380);
    const dayAt = (x: number, y: number) => (document.elementsFromPoint(x, y).find((n) => (n as HTMLElement).dataset?.date) as HTMLElement | undefined) ?? null;
    let target = { date: event.start.date, dMin: 0, newDur: durationMin, left: 0 };

    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!armed) {
        if (Math.hypot(dx, dy) > 8) cleanup(); // the finger moved: it is a scroll
        return;
      }
      if (!dragging && Math.hypot(dx, dy) < 4) return;
      dragging = true;
      moved.current = true;
      ev.preventDefault();
      const dMin = Math.round(((dy / hourPx) * 60) / SNAP) * SNAP;
      if (kind === "resize") {
        const newDur = Math.max(SNAP, durationMin + dMin);
        target = { ...target, dMin: 0, newDur };
        setShift({ x: 0, y: 0, label: `${fromMin(startMin)}–${fromMin(startMin + newDur)}`, h: ((newDur - durationMin) / 60) * hourPx, sig });
        return;
      }
      const dayEl = dayAt(ev.clientX, ev.clientY);
      const date = dayEl?.dataset.date ?? event.start.date;
      const own = el.parentElement!.getBoundingClientRect();
      const left = dayEl ? dayEl.getBoundingClientRect().left - own.left : 0;
      const newStart = Math.max(0, Math.min(startMin + dMin, 24 * 60 - SNAP));
      target = { date, dMin: newStart - startMin, newDur: durationMin, left };
      setShift({ x: left, y: ((newStart - startMin) / 60) * hourPx, label: `${date !== event.start.date ? `${date.slice(5)} · ` : ""}${fromMin(newStart)}`, h: 0, sig });
    };
    const up = () => {
      cleanup();
      if (!dragging) return;
      const same = target.date === event.start.date && target.dMin === 0 && target.newDur === durationMin;
      if (same) return setShift(null);
      const prev = { date: event.start.date, time: fromMin(startMin), durationMinutes: durationMin };
      const next = { date: target.date, time: fromMin(startMin + target.dMin), durationMinutes: kind === "resize" ? target.newDur : undefined };
      void moveEventAction({ id: event.id, occurrenceDate: event.isOccurrence ? event.start.date : undefined, ...next }).then((r) => {
        if (!r.ok) {
          setShift(null);
          return cal.toast({ text: t(r.error), tone: "warn" });
        }
        cal.toast({
          text: kind === "resize" ? t("اتغيّرت المدة: {title}", { title: event.title }) : t("انتقل: {title} ← {when}", { title: event.title, when: `${next.date.slice(5)} ${next.time}` }),
          tone: r.conflicts.length ? "warn" : undefined,
          undo: () => void moveEventAction({ id: event.id, occurrenceDate: next.date === prev.date ? event.start.date : next.date, ...prev }),
        });
      });
    };
    function cleanup() {
      clearTimeout(timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cleanup);
    }
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cleanup);
  };

  return (
    <div
      ref={ref}
      role="button"
      tabIndex={0}
      aria-label={`${event.title} ${event.start.time ?? ""}`}
      onClick={() => {
        if (moved.current) {
          moved.current = false;
          return;
        }
        cal.edit(event);
      }}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), cal.edit(event))}
      onPointerDown={(e) => begin(e, "move")}
      className={`absolute z-[1] touch-pan-y overflow-hidden rounded-md border-s-2 px-2 py-1 text-start text-xs outline-none transition-[background-color,box-shadow] focus-visible:ring-2 focus-visible:ring-accent/60 ${movable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"} ${shift ? "z-20 shadow-lg ring-1 ring-accent/50" : ""} ${className}`}
      style={{
        top: top + 1,
        height: Math.max(height - 2 + (shift?.h ?? 0), 20),
        insetInlineStart: `calc(${(col / cols) * 100}% + 2px)`,
        width: `calc(${100 / cols}% - 4px)`,
        transform: shift ? `translate(${shift.x}px, ${shift.y}px)` : undefined,
        transitionDuration: shift ? "0ms" : undefined,
      }}
    >
      {children}
      {shift && <span className="absolute inset-x-0 bottom-0 bg-accent px-2 py-0.5 text-[10px] font-medium text-accent-ink">{shift.label}</span>}
      {movable && height >= 30 && <span onPointerDown={(e) => begin(e, "resize")} aria-hidden className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize" />}
    </div>
  );
}

/** A small chip in a month cell: click = edit. */
export function EventChip({ event, className, children }: { event: EventDTO; className: string; children: ReactNode }) {
  const cal = useCalendar();
  return (
    <button type="button" onClick={() => cal.edit(event)} className={`pointer-events-auto flex w-full items-center gap-1 truncate rounded px-1 py-px text-start text-[11px] ${className}`}>
      {children}
    </button>
  );
}

/** The «+» that appears on a month cell (always visible on touch screens). */
export function MonthAdd({ date }: { date: string }) {
  const t = useT();
  const cal = useCalendar();
  return (
    <button type="button" onClick={() => cal.create(date, "10:00")} aria-label={t("موعد جديد")} className="pointer-events-auto absolute end-1 top-1 hidden size-6 place-items-center rounded-full text-faint opacity-0 transition hover:bg-raised hover:text-foreground group-hover:opacity-100 focus:opacity-100 md:grid">
      <Plus className="size-3.5" aria-hidden />
    </button>
  );
}

/** A row of the day's agenda that opens the event. */
export function AgendaRow({ event, children, className }: { event: EventDTO; children: ReactNode; className?: string }) {
  const cal = useCalendar();
  return (
    <li className={className}>
      <button type="button" onClick={() => cal.edit(event)} className="flex w-full items-baseline gap-4 text-start">
        {children}
      </button>
    </li>
  );
}

