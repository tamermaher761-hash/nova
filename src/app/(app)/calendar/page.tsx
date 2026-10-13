import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DateTime } from "luxon";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { SegTabs } from "@/components/shell/seg-tabs";
import { requireUserContext } from "@/server/auth/context";
import { nowIn } from "@/lib/time";
import { loadCalendar, type DayData } from "@/components/calendar/data";
import { DayAgenda, Legend, MonthGrid, TimeGrid } from "@/components/calendar/views";
import { CalendarProvider, NewEventButton, QuickAdd } from "@/components/calendar/calendar-client";
import { getLocale, getT } from "@/lib/i18n/server";
import { SyncPanel } from "@/components/calendar/sync-panel";
import { listIngestTokens } from "@/server/expenses/ingest";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("التقويم") };
}

type View = "day" | "week" | "month";
const VIEWS: { v: View; label: string }[] = [
  { v: "day", label: "يوم" },
  { v: "week", label: "أسبوع" },
  { v: "month", label: "شهر" },
];
const EMPTY: DayData = { timed: [], untimed: [] };
const startOfWeek = (d: DateTime) => d.minus({ days: (d.weekday + 1) % 7 }).startOf("day"); // week starts Saturday

export default function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  return (
    <main className="mx-auto w-full max-w-5xl px-6 pb-24 pt-12 md:px-12 md:pt-20">
      <Suspense fallback={<div className="h-[32rem] animate-pulse rounded-2xl bg-surface" />}>
        <CalendarContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function CalendarContent({ searchParams }: Pick<PageProps<"/calendar">, "searchParams">) {
  const t = await getT();
  const sp = await searchParams;
  const ctx = await requireUserContext();
  const now = nowIn(ctx.timezone);
  const today = now.startOf("day");
  const todayIso = today.toISODate()!;
  const view: View = sp.view === "day" || sp.view === "week" ? sp.view : "month";
  const parsed = typeof sp.d === "string" ? DateTime.fromISO(sp.d) : null;
  const sel = parsed?.isValid ? parsed.startOf("day") : today;
  const selIso = sel.toISODate()!;

  const first = view === "month" ? startOfWeek(sel.startOf("month")) : view === "week" ? startOfWeek(sel) : sel;
  const weeks = view === "month" ? Math.ceil((sel.endOf("month").diff(first, "days").days + 1) / 7) : 1;
  const count = view === "month" ? weeks * 7 : view === "week" ? 7 : 1;
  const last = first.plus({ days: count - 1 });
  const [data, feeds] = await Promise.all([loadCalendar(ctx, first, last), listIngestTokens(ctx.userId, "calendar")]);
  const dates = Array.from({ length: count }, (_, i) => first.plus({ days: i }));

  const step = view === "month" ? { months: 1 } : view === "week" ? { weeks: 1 } : { days: 1 };
  const href = (d: DateTime, v: View = view) => `/calendar?view=${v}&d=${d.toISODate()}`;
  const loc = await getLocale();
  const ar = (d: DateTime, f: string) => d.setLocale(loc).toFormat(f);
  const title =
    view === "month" ? ar(sel, "LLLL yyyy") : view === "week" ? `${ar(first, "d LLL")} – ${ar(last, "d LLL yyyy")}` : ar(sel, "cccc d LLLL");
  const rel = view === "day" ? (selIso === todayIso ? t("اليوم") : sel.equals(today.plus({ days: 1 })) ? t("بكرا") : sel.equals(today.minus({ days: 1 })) ? t("مبارح") : null) : null;

  // Summary for the visible range (only the selected month in month view)
  const inScope = dates.filter((d) => view !== "month" || d.month === sel.month).map((d) => data.get(d.toISODate()!) ?? EMPTY);
  const all = inScope.flatMap((d) => [...d.timed, ...d.untimed]);
  const nEvents = all.filter((i) => i.kind === "event").length;
  const nTasks = all.filter((i) => i.kind === "task").length;
  const nowMin = now.hour * 60 + now.minute;
  const weekStrip = view === "week" ? dates : Array.from({ length: 7 }, (_, i) => startOfWeek(sel).plus({ days: i }));

  return (
    <CalendarProvider>
    <div className="flex flex-col gap-10">
      {/* Header */}
      <header className="nova-glow relative flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
        <div className="nova-stagger">
          <div className="mb-5 flex items-center gap-3">
            <span className="nova-badge" aria-hidden>
              <CalendarDays strokeWidth={1.5} />
            </span>
            <p className="eyebrow">{t("التقويم")}{rel ? ` · ${rel}` : ""}</p>
          </div>
          <h1 className="text-4xl font-light tracking-tight md:text-5xl">{title}</h1>
          <p className="mt-3 text-sm text-faint">{nEvents || nTasks ? t("{nEvents} موعد · {nTasks} مهمة", { nEvents, nTasks }) : t("لا شيء مسجّل هون")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <NewEventButton date={selIso >= todayIso ? selIso : todayIso} />
          <SegTabs label={t("طريقة العرض")} className="w-56" current={VIEWS.findIndex((x) => x.v === view)} items={VIEWS.map(({ v, label }) => ({ href: href(sel, v), label: t(label) }))} />
          <div className="flex items-center gap-1 rounded-full border border-line p-1">
            <Link href={href(sel.minus(step))} aria-label={t("السابق")} className="grid size-8 place-items-center rounded-full text-muted transition-colors hover:bg-foreground/[0.05] hover:text-foreground">
              <ChevronRight className="size-4" strokeWidth={1.4} aria-hidden />
            </Link>
            <Link href={href(today)} className="rounded-full px-3 py-1 text-sm text-muted transition-colors hover:bg-foreground/[0.05] hover:text-foreground">
              {t("اليوم")}
            </Link>
            <Link href={href(sel.plus(step))} aria-label={t("التالي")} className="grid size-8 place-items-center rounded-full text-muted transition-colors hover:bg-foreground/[0.05] hover:text-foreground">
              <ChevronLeft className="size-4" strokeWidth={1.4} aria-hidden />
            </Link>
          </div>
        </div>
      </header>

      <QuickAdd today={todayIso} />

      {/* Day strip (phones in week view, everyone in day view) */}
      {(view === "day" || view === "week") && (
        <div className={`grid grid-cols-7 gap-1 ${view === "week" ? "md:hidden" : ""}`}>
          {weekStrip.map((d) => {
            const iso = d.toISODate()!;
            const dd = data.get(iso);
            const has = !!dd && dd.timed.length + dd.untimed.length > 0;
            const active = iso === selIso;
            return (
              <Link
                key={iso}
                href={href(d)}
                aria-current={active ? "date" : undefined}
                className={`flex flex-col items-center gap-1.5 rounded-xl py-2.5 text-xs transition-colors duration-300 ${active ? "bg-raised text-foreground" : "text-muted hover:text-foreground"}`}
              >
                <span className="text-[10px] text-faint">{ar(d, "ccc")}</span>
                <span className={`text-base font-light ${iso === todayIso ? "text-accent" : ""}`}>{d.day}</span>
                <span className={`size-1 rounded-full ${has ? "bg-muted" : "bg-transparent"}`} />
              </Link>
            );
          })}
        </div>
      )}

      {view === "month" && (
        <div className="grid gap-12 lg:grid-cols-[1fr_20rem]">
          <MonthGrid first={first} weeks={weeks} month={sel.month} data={data} todayIso={todayIso} selectedIso={selIso} />
          <DayAgenda date={sel} data={data.get(selIso) ?? EMPTY} isToday={selIso === todayIso} />
        </div>
      )}

      {view === "week" && (
        <>
          <div className="hidden md:block">
            <TimeGrid dates={dates} data={data} todayIso={todayIso} nowMin={nowMin} />
          </div>
          <div className="md:hidden">
            <TimeGrid dates={[dates.find((d) => d.toISODate() === selIso) ?? dates[0]]} data={data} todayIso={todayIso} nowMin={nowMin} />
          </div>
        </>
      )}

      {view === "day" && <TimeGrid dates={[sel]} data={data} todayIso={todayIso} nowMin={nowMin} />}

      <details className="nova-panel px-5 py-4 md:px-6">
        <summary className="cursor-pointer list-none text-[14px] font-light [&::-webkit-details-marker]:hidden">{t("مزامنة واستيراد")}</summary>
        <div className="mt-5">
          <SyncPanel feeds={feeds.map((f) => ({ id: f.id, name: f.name, lastUsedAt: f.lastUsedAt?.toISOString() ?? null }))} />
        </div>
      </details>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Legend />
        <Link href="/chat" className="text-xs text-faint transition-colors hover:text-accent">
          {t("أو احكي لـ Oplex بالشات ←")}
        </Link>
      </div>
    </div>
    </CalendarProvider>
  );
}
