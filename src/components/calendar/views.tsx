import Link from "next/link";
import { DateTime } from "luxon";
import { AutoScroll } from "./auto-scroll";
import { layoutColumns, type CalItem, type DayData, type Tone } from "./data";
import { AgendaRow, EventBlock, EventChip, MonthAdd, SlotLayer } from "./grid-client";
import { getLocale, getT } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locales";

export const TONE: Record<Tone, { block: string; dot: string; chip: string; label: string }> = {
  event: { block: "border-foreground/70 bg-raised text-foreground", dot: "bg-foreground", chip: "bg-raised text-foreground", label: "موعد" },
  important: { block: "border-accent bg-accent/10 text-foreground", dot: "bg-accent", chip: "bg-accent/10 text-foreground", label: "مهم" },
  task: { block: "border-line-strong bg-transparent text-muted", dot: "bg-muted", chip: "bg-transparent text-muted ring-1 ring-inset ring-line-strong", label: "مهمة" },
  overdue: { block: "border-danger/70 bg-transparent text-danger", dot: "bg-danger", chip: "bg-transparent text-danger ring-1 ring-inset ring-danger/40", label: "متأخرة" },
  reminder: { block: "border-faint bg-transparent text-muted", dot: "bg-faint", chip: "bg-transparent text-muted", label: "تذكير" },
};

const HOUR = 56; // px per hour
export const fmtMin = (m: number, loc: Locale = "ar") => DateTime.fromObject({ hour: Math.floor(m / 60) % 24, minute: m % 60 }).setLocale(loc).toFormat("h:mm a");
const hourLabel = (h: number, loc: Locale) => DateTime.fromObject({ hour: h % 24 }).setLocale(loc).toFormat("h a");

const EMPTY: DayData = { timed: [], untimed: [] };

/** Hours shown: at least 7:00–23:00, stretched to fit anything earlier/later. */
function hourRange(days: DayData[]) {
  const all = days.flatMap((d) => d.timed);
  const start = Math.min(7, ...all.map((i) => Math.floor(i.start! / 60)));
  const end = Math.max(23, ...all.map((i) => Math.ceil(i.end! / 60)));
  return { start, end: Math.min(end, 24) };
}

/** Time grid for 1..7 days with positioned blocks, overlap columns and a "now" line. */
export async function TimeGrid({ dates, data, todayIso, nowMin }: { dates: DateTime[]; data: Map<string, DayData>; todayIso: string; nowMin: number }) {
  const tx = await getT();
  const loc = await getLocale();
  const days = dates.map((d) => data.get(d.toISODate()!) ?? EMPTY);
  const { start, end } = hourRange(days);
  const height = (end - start) * HOUR;
  const multi = dates.length > 1;
  const hasUntimed = days.some((d) => d.untimed.length);
  // Open at the earliest of: first item, or "now" when today is visible (minus an hour of context).
  const showsToday = dates.some((d) => d.toISODate() === todayIso);
  const firstItem = Math.min(...days.flatMap((d) => d.timed.map((i) => i.start!)), 24 * 60);
  const anchor = Math.min(firstItem, showsToday ? nowMin : 24 * 60);
  const scrollTo = anchor >= 24 * 60 ? 0 : ((anchor - 60 - start * 60) / 60) * HOUR;

  return (
    <div className="nova-panel overflow-hidden">
      {multi && (
        <div className="grid border-b border-line" style={{ gridTemplateColumns: `3rem repeat(${dates.length}, minmax(0,1fr))` }}>
          <div />
          {dates.map((d) => {
            const iso = d.toISODate()!;
            return (
              <Link key={iso} href={`/calendar?view=day&d=${iso}`} className="flex flex-col items-center py-2 text-xs hover:bg-raised">
                <span className="text-muted">{d.setLocale(loc).toFormat("ccc")}</span>
                <span className={`mt-0.5 grid size-7 place-items-center rounded-full text-sm ${iso === todayIso ? "bg-accent font-medium text-accent-ink shadow-[0_0_14px_rgb(91_124_255/0.5)]" : ""}`}>{d.day}</span>
              </Link>
            );
          })}
        </div>
      )}

      {hasUntimed && (
        <div className="grid border-b border-line" style={{ gridTemplateColumns: `3rem repeat(${dates.length}, minmax(0,1fr))` }}>
          <div className="px-1 py-2 text-[10px] leading-tight text-muted">{tx("طول اليوم")}</div>
          {days.map((d, i) => (
            <div key={i} className="flex min-w-0 flex-col gap-1 border-s border-line p-1">
              {d.untimed.map((it) =>
                it.event ? (
                  <EventChip key={it.key} event={it.event} className={`font-medium ${TONE[it.tone].chip}`}>
                    {it.title}
                  </EventChip>
                ) : (
                  <span key={it.key} title={it.title} className={`truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium ${TONE[it.tone].chip}`}>
                    {it.title}
                  </span>
                ),
              )}
            </div>
          ))}
        </div>
      )}

      <AutoScroll className="max-h-[70vh] overflow-y-auto" top={scrollTo}>
        <div className="relative grid" style={{ gridTemplateColumns: `3rem repeat(${dates.length}, minmax(0,1fr))`, height }}>
          {/* hour gutter + lines */}
          <div className="relative">
            {Array.from({ length: end - start }, (_, i) => (
              <span key={i} className="absolute end-1.5 -translate-y-1/2 text-[10px] text-muted" style={{ top: i * HOUR }}>
                {i === 0 ? "" : hourLabel(start + i, loc)}
              </span>
            ))}
          </div>
          {dates.map((d, di) => {
            const iso = d.toISODate()!;
            const isToday = iso === todayIso;
            return (
              <div key={iso} className={`relative border-s border-line ${isToday && multi ? "bg-foreground/[0.02]" : ""}`}>
                {Array.from({ length: end - start }, (_, i) => (
                  <div key={i} className="pointer-events-none absolute inset-x-0 border-t border-line" style={{ top: i * HOUR }} />
                ))}
                <SlotLayer date={iso} startHour={start} hourPx={HOUR} />
                {layoutColumns(days[di].timed).map(({ item, col, cols }) => (
                  <Block key={item.key} item={item} top={((item.start! - start * 60) / 60) * HOUR} height={((item.end! - item.start!) / 60) * HOUR} col={col} cols={cols} compact={multi} loc={loc} />
                ))}
                {isToday && nowMin >= start * 60 && nowMin <= end * 60 && (
                  <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: ((nowMin - start * 60) / 60) * HOUR }}>
                    <span className="-ms-1 size-1.5 rounded-full bg-accent" />
                    <span className="h-px flex-1 bg-accent/70" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </AutoScroll>
    </div>
  );
}

function Block({ item, top, height, col, cols, compact, loc }: { item: CalItem; top: number; height: number; col: number; cols: number; compact: boolean; loc: Locale }) {
  const short = height < 34;
  const inner = (
    <>
      <p className={`flex items-center gap-1 font-medium ${short ? "truncate" : "line-clamp-2"}`}>
        {item.event?.repeat || item.event?.seriesId ? <span aria-hidden className="shrink-0 opacity-70">↻</span> : null}
        <span className="truncate">{item.title}</span>
      </p>
      {!short && (
        <p className="truncate text-[10px] opacity-75">
          {fmtMin(item.start!, loc)}
          {item.kind === "event" ? ` – ${fmtMin(item.end!, loc)}` : ""}
          {item.location && !compact ? ` · ${item.location}` : ""}
        </p>
      )}
    </>
  );
  if (item.event)
    return (
      <EventBlock event={item.event} top={top} height={height} col={col} cols={cols} hourPx={HOUR} startMin={item.start!} durationMin={item.end! - item.start!} className={TONE[item.tone].block}>
        {inner}
      </EventBlock>
    );
  return (
    <div
      title={`${item.title} · ${fmtMin(item.start!, loc)}`}
      className={`pointer-events-none absolute z-[1] overflow-hidden rounded-md border-s-2 px-2 py-1 text-xs ${TONE[item.tone].block}`}
      style={{ top: top + 1, height: Math.max(height - 2, 20), insetInlineStart: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 4px)` }}
    >
      {inner}
    </div>
  );
}

/** Month grid: dots on phones, colored chips on larger screens. */
export async function MonthGrid({ first, weeks, month, data, todayIso, selectedIso }: { first: DateTime; weeks: number; month: number; data: Map<string, DayData>; todayIso: string; selectedIso: string }) {
  const tx = await getT();
  const loc = await getLocale();
  const WEEKDAYS = [tx("سبت"), tx("أحد"), tx("اثنين"), tx("ثلاثاء"), tx("أربعاء"), tx("خميس"), tx("جمعة")];
  return (
    <div className="nova-panel overflow-hidden">
      <div className="grid grid-cols-7 border-b border-line text-center text-[11px] text-faint">
        {WEEKDAYS.map((w) => (
          <div key={w} className="py-2">
            {w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {Array.from({ length: weeks * 7 }, (_, i) => {
          const d = first.plus({ days: i });
          const iso = d.toISODate()!;
          const dd = data.get(iso) ?? EMPTY;
          const items = [...dd.untimed, ...dd.timed];
          const out = d.month !== month;
          const sel = iso === selectedIso;
          return (
            <div key={iso} className="group relative">
            <Link
              href={`/calendar?view=month&d=${iso}`}
              scroll={false}
              aria-current={sel ? "date" : undefined}
              aria-label={`${d.setLocale(loc).toFormat("cccc d LLLL")}${items.length ? ` · ${items.length}` : ""}`}
              className={`group flex h-full min-h-[4.25rem] flex-col items-center gap-1 border-b border-e border-line p-1 transition hover:bg-raised md:min-h-28 md:items-stretch md:p-1.5 ${out ? "bg-foreground/[0.015] text-muted/60" : ""}`}
            >
              <span
                className={`grid size-7 place-items-center rounded-full text-sm transition ${
                  iso === todayIso ? "bg-accent font-medium text-accent-ink shadow-[0_0_14px_rgb(91_124_255/0.5)]" : sel ? "ring-1 ring-foreground/50" : "group-hover:bg-raised"
                }`}
              >
                {d.day}
              </span>
              <span className="flex flex-wrap justify-center gap-0.5 md:hidden">
                {items.slice(0, 3).map((it) => (
                  <span key={it.key} className={`h-1 w-2.5 rounded-full ${TONE[it.tone].dot}`} />
                ))}
                {items.length > 3 && <span className="text-[9px] leading-none text-muted">+{items.length - 3}</span>}
              </span>
              <span className="hidden min-w-0 flex-col gap-0.5 md:flex">
                {items.slice(0, 3).map((it) => (
                  <span key={it.key} className={`flex items-center gap-1 truncate rounded px-1 py-px text-[11px] opacity-0 ${TONE[it.tone].chip}`} aria-hidden>
                    {it.title}
                  </span>
                ))}
                {items.length > 3 && <span className="px-1 text-[11px] opacity-0">+{items.length - 3}</span>}
              </span>
            </Link>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 top-9 hidden min-w-0 flex-col gap-0.5 px-1.5 md:flex">
              {items.slice(0, 3).map((it) => {
                const label = (
                  <>
                    {it.start !== null && <span className="shrink-0 opacity-70">{fmtMin(it.start, loc).replace(/:00/, "")}</span>}
                    <span className="truncate">{it.title}</span>
                  </>
                );
                return it.event ? (
                  <EventChip key={it.key} event={it.event} className={TONE[it.tone].chip}>
                    {label}
                  </EventChip>
                ) : (
                  <span key={it.key} className={`flex items-center gap-1 truncate rounded px-1 py-px text-[11px] ${TONE[it.tone].chip}`}>
                    {label}
                  </span>
                );
              })}
              {items.length > 3 && <span className="px-1 text-[11px] text-muted">{tx("+{n} كمان", { n: items.length - 3 })}</span>}
            </div>
            <MonthAdd date={iso} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** A clean agenda list for one day (used beside the month grid). */
export async function DayAgenda({ date, data, isToday }: { date: DateTime; data: DayData; isToday: boolean }) {
  const tx = await getT();
  const loc = await getLocale();
  const items = [...data.untimed, ...data.timed];
  return (
    <section key={date.toISODate()} className="nova-fade">
      <div className="flex items-baseline justify-between gap-2 border-b border-line pb-3">
        <h3 className="eyebrow">
          {isToday ? tx("اليوم ·") : ""}
          {date.setLocale(loc).toFormat("cccc d LLLL")}
        </h3>
        <Link href={`/calendar?view=day&d=${date.toISODate()}`} className="text-xs text-faint transition-colors hover:text-foreground">
          {tx("عرض اليوم")}
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="py-8 text-sm text-faint">{tx("يوم فاضي.")}</p>
      ) : (
        <ol>
          {items.map((it) => (
            <AgendaItem key={it.key} item={it} className="border-b border-line py-4">
              <span className="w-16 shrink-0 text-xs tabular-nums text-muted">{it.start !== null ? fmtMin(it.start, loc) : it.kind === "event" ? tx("طول اليوم") : "—"}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className={`size-1.5 shrink-0 rounded-full ${TONE[it.tone].dot}`} />
                  <span className="truncate text-[15px]">{it.title}</span>
                </span>
                {(it.location || (it.kind === "event" && it.start !== null)) && (
                  <span className="mt-1 block truncate ps-3.5 text-xs text-faint">
                    {it.kind === "event" && it.start !== null ? tx("حتى {v1}", { v1: fmtMin(it.end!, loc) }) : ""}
                    {it.location ? ` · ${it.location}` : ""}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-[11px] text-faint">{tx(TONE[it.tone].label)}</span>
            </AgendaItem>
          ))}
        </ol>
      )}
    </section>
  );
}

/** One row of the day's list: an event opens the editor; tasks and reminders are plain rows. */
function AgendaItem({ item, className, children }: { item: CalItem; className: string; children: React.ReactNode }) {
  return item.event ? (
    <AgendaRow event={item.event} className={className}>
      {children}
    </AgendaRow>
  ) : (
    <li className={`${className} flex items-baseline gap-4`}>{children}</li>
  );
}

export async function Legend() {
  const tx = await getT();
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-faint">
      {(["event", "important", "task", "reminder"] as const).map((t) => (
        <span key={t} className="inline-flex items-center gap-1.5">
          <span className={`size-1.5 rounded-full ${TONE[t].dot}`} /> {tx(TONE[t].label)}
        </span>
      ))}
    </div>
  );
}
