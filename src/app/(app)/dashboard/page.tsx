import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DateTime } from "luxon";
import { requireUserContext } from "@/server/auth/context";
import { activeFocus } from "@/server/services/focus.service";
import { buildBriefing } from "@/server/planning/planner";
import { loadCalendar, type CalItem } from "@/components/calendar/data";
import { fmtMin } from "@/components/calendar/views";
import { WhatNow } from "@/components/planning/what-now";
import { FocusTimer } from "@/components/planning/focus-timer";
import { InstallPrompt } from "@/components/pwa/install-prompt";
import { getLocale, getT } from "@/lib/i18n/server";
import type { T } from "@/lib/i18n/translate";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("اليوم") };
}

export default function DashboardPage() {
  return (
    <main className="mx-auto w-full max-w-4xl px-6 pb-24 pt-12 md:px-12 md:pt-20">
      <Suspense fallback={<Skeleton />}>
        <Today />
      </Suspense>
    </main>
  );
}

function Skeleton() {
  return (
    <div className="flex flex-col gap-6">
      <div className="h-3 w-32 animate-pulse rounded bg-surface" />
      <div className="h-10 w-72 animate-pulse rounded bg-surface" />
      <div className="mt-10 h-px bg-line" />
      <div className="h-40 animate-pulse rounded bg-surface" />
    </div>
  );
}

const greeting = (h: number) => (h < 5 ? "ليلة هادية" : h < 12 ? "صباح الخير" : h < 18 ? "مساء الخير" : "مساء النور");
const KIND_LABEL = { event: "موعد", task: "مهمة", reminder: "تذكير" } as const;

function untilText(mins: number, t: T) {
  if (mins < 1) return t("الآن");
  if (mins < 60) return t("بعد {mins} دقيقة", { mins });
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 1) return m ? t("بعد ساعة و{m} دقيقة", { m }) : t("بعد ساعة");
  if (h === 2) return m ? t("بعد ساعتين و{m} دقيقة", { m }) : t("بعد ساعتين");
  return m ? t("بعد {h} ساعات و{m} دقيقة", { h, m }) : t("بعد {h} ساعات");
}
const plural = (n: number, one: string, two: string, many: string) => (n === 1 ? one : n === 2 ? two : `${n} ${many}`);

async function Today() {
  const t = await getT();
  const ctx = await requireUserContext();
  const loc = await getLocale();
  const now = DateTime.now().setZone(ctx.timezone).setLocale(loc);
  const today = now.startOf("day");
  const nowMin = now.hour * 60 + now.minute;
  const [briefing, focus, cal] = await Promise.all([buildBriefing(ctx), activeFocus(ctx), loadCalendar(ctx, today, today.plus({ days: 6 }))]);

  const day = cal.get(today.toISODate()!) ?? { timed: [], untimed: [] };
  const items = [...day.untimed, ...day.timed];
  const current = day.timed.find((i) => i.kind === "event" && i.start! <= nowMin && i.end! > nowMin);
  const next = day.timed.find((i) => i.kind === "event" && i.start! > nowMin);
  const focusItem = current ?? next;

  const nextDays = Array.from({ length: 6 }, (_, i) => today.plus({ days: i + 1 }))
    .map((d) => ({ d, items: [...(cal.get(d.toISODate()!)?.untimed ?? []), ...(cal.get(d.toISODate()!)?.timed ?? [])] }))
    .filter((x) => x.items.length)
    .slice(0, 4);

  const nEvents = items.filter((i) => i.kind === "event").length;
  const nTasks = items.filter((i) => i.kind === "task").length;
  const parts = [nEvents && plural(nEvents, t("موعد واحد"), t("موعدين"), t("مواعيد")), nTasks && plural(nTasks, t("مهمة وحدة"), t("مهمتين"), t("مهام"))].filter(Boolean);
  const summary = parts.length ? t("عندك {v1} اليوم.", { v1: parts.join(t("و") === "و" ? " و" : ` ${t("و")} `) }) : t("يومك فاضي. مساحة حلوة لشي جديد.");

  return (
    <div className="flex flex-col">
      {/* Masthead */}
      <header className="nova-glow nova-stagger relative">
        <p className="eyebrow">{now.toFormat("cccc · d LLLL")}</p>
        <h1 className="mt-4 text-4xl font-light leading-tight tracking-tight md:text-5xl">
          {t(greeting(now.hour))}{t("،")} {ctx.name}.
        </h1>
        <p className="mt-4 max-w-md text-lg font-light leading-relaxed text-muted">
          {summary}
          {briefing.overdue > 0 && <span className="text-danger"> {plural(briefing.overdue, t("وفي مهمة متأخرة."), t("وفي مهمتين متأخرين."), t("متأخرة."))}</span>}
        </p>
      </header>

      {/* Now */}
      <section className="nova-rise nova-panel mt-14 p-6 md:p-8" style={{ animationDelay: "80ms" }}>
        <div className="flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            <p className="eyebrow">{current ? t("الآن") : t("التالي")}</p>
            {focusItem ? (
              <Link href="/calendar?view=day" className="group mt-3 block">
                <p className="truncate text-2xl font-light transition-colors group-hover:text-accent md:text-3xl">{focusItem.title}</p>
                <p className="mt-2 text-sm text-muted">
                  {fmtMin(focusItem.start!, loc)} – {fmtMin(focusItem.end!, loc)}
                  {focusItem.location ? ` · ${focusItem.location}` : ""}
                  {!current && next ? <span className="text-faint"> · {untilText(next.start! - nowMin, t)}</span> : null}
                </p>
              </Link>
            ) : (
              <p className="mt-3 text-2xl font-light text-muted">{t("لا شيء قادم اليوم")}</p>
            )}
          </div>
          <div className="md:w-72">{focus ? <FocusTimer session={focus} /> : <WhatNow timezone={ctx.timezone} />}</div>
        </div>
      </section>

      <div className="nova-rise mt-6 grid gap-6 md:grid-cols-[1.4fr_1fr]" style={{ animationDelay: "160ms" }}>
        {/* Today */}
        <section className="nova-panel p-6">
          <div className="flex items-baseline justify-between border-b border-line pb-3">
            <h2 className="eyebrow">{t("جدول اليوم")}</h2>
            <Link href="/calendar?view=day" className="text-xs text-faint transition-colors hover:text-foreground">
              {t("التقويم")}
            </Link>
          </div>
          {items.length === 0 ? (
            <p className="py-10 text-sm text-faint">{t("لا مواعيد ولا مهام. احكي لـ Oplex شو عندك.")}</p>
          ) : (
            <ol>
              {items.map((it) => (
                <Row key={it.key} item={it} past={it.end !== null && it.end <= nowMin} live={it === current} />
              ))}
            </ol>
          )}
        </section>

        <div className="flex flex-col gap-6">
          {briefing.priorities.length > 0 && (
            <section className="nova-panel p-6">
              <h2 className="eyebrow border-b border-line pb-3">{t("الأولويات")}</h2>
              <ol>
                {briefing.priorities.map((p, i) => (
                  <li key={p} className="flex items-baseline gap-4 border-b border-line py-4 text-[15px]">
                    <span className="w-5 shrink-0 text-xs tabular-nums text-faint">{String(i + 1).padStart(2, "0")}</span>
                    <span className="truncate">{p}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="nova-panel p-6">
            <h2 className="eyebrow border-b border-line pb-3">{t("الأيام الجاية")}</h2>
            {nextDays.length === 0 ? (
              <p className="py-6 text-sm text-faint">{t("لا شيء مسجّل هالأسبوع.")}</p>
            ) : (
              <ul>
                {nextDays.map(({ d, items: list }) => (
                  <li key={d.toISODate()} className="border-b border-line py-4">
                    <Link href={`/calendar?view=day&d=${d.toISODate()}`} className="group block">
                      <p className="text-xs text-faint transition-colors group-hover:text-muted">
                        {d.equals(today.plus({ days: 1 })) ? t("بكرا") : d.toFormat("cccc")} · {d.toFormat("d LLLL")}
                      </p>
                      <ul className="mt-2 flex flex-col gap-1.5">
                        {list.slice(0, 3).map((it) => (
                          <li key={it.key} className="flex items-baseline justify-between gap-4 text-[15px]">
                            <span className="truncate">{it.title}</span>
                            <span className="shrink-0 text-xs tabular-nums text-faint">{it.start !== null ? fmtMin(it.start, loc) : ""}</span>
                          </li>
                        ))}
                        {list.length > 3 && <li className="text-xs text-faint">{t("و{n} غيرهم", { n: list.length - 3 })}</li>}
                      </ul>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <div className="mt-20">
        <InstallPrompt />
      </div>
    </div>
  );
}

async function Row({ item, past, live }: { item: CalItem; past: boolean; live: boolean }) {
  const t = await getT();
  const loc = await getLocale();
  return (
    <li className={`flex items-baseline gap-5 border-b border-line py-4 transition-opacity ${past ? "opacity-40" : ""}`}>
      <span className="w-16 shrink-0 text-xs tabular-nums text-muted">{item.start !== null ? fmtMin(item.start, loc) : item.kind === "event" ? t("طول اليوم") : "—"}</span>
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[15px] ${past ? "line-through decoration-faint" : ""}`}>{item.title}</span>
        {item.location && <span className="mt-0.5 block truncate text-xs text-faint">{item.location}</span>}
      </span>
      {live ? (
        <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-accent">
          <span className="nova-orb size-1.5 rounded-full bg-accent" /> {t("الآن")}
        </span>
      ) : (
        <span className={`shrink-0 text-[11px] ${item.tone === "overdue" ? "text-danger" : "text-faint"}`}>{item.tone === "overdue" ? t("متأخرة") : t(KIND_LABEL[item.kind])}</span>
      )}
    </li>
  );
}
