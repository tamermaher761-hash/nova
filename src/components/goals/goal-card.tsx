"use client";

import Link from "next/link";
import { useOptimistic, useTransition } from "react";
import { Check, Target } from "lucide-react";
import { EmptyState } from "@/components/shell/page-kit";
import { DateTime } from "luxon";
import type { GoalDTO } from "@/server/services/goal.service";
import { setGoalStatusAction, toggleGoalTaskAction, toggleMilestoneAction } from "@/server/actions/goals";
import { useLocale, useT } from "@/lib/i18n/client";
import type { Locale } from "@/lib/i18n/locales";
import { Arrow } from "@/components/shell/arrow";

const fmt = (d: string | null, loc: Locale) => (d ? DateTime.fromISO(d).setLocale(loc).toFormat("d LLL") : null);

/** One goal: progress ring, milestones as a stepped path, open tasks — all toggle instantly (optimistic). */
export function GoalCard({ goal, index }: { goal: GoalDTO; index: number }) {
  const tx = useT();
  const loc = useLocale();
  const [, start] = useTransition();
  const [g, apply] = useOptimistic(goal, (cur, a: { kind: "m" | "t"; id: string; done: boolean }) => {
    if (a.kind === "m") {
      const milestones = cur.milestones.map((m) => (m.id === a.id ? { ...m, done: a.done } : m));
      const m = milestones.filter((x) => x.done).length / Math.max(milestones.length, 1);
      const t = cur.tasks.total ? cur.tasks.done / cur.tasks.total : null;
      return { ...cur, milestones, progress: Math.round((t === null ? m : m * 0.6 + t * 0.4) * 100) };
    }
    return { ...cur, tasks: { ...cur.tasks, open: cur.tasks.open.filter((x) => x.id !== a.id), done: cur.tasks.done + 1 } };
  });

  const toggleM = (id: string, done: boolean) =>
    start(async () => {
      apply({ kind: "m", id, done });
      await toggleMilestoneAction(id, done);
    });
  const doneTask = (id: string) =>
    start(async () => {
      apply({ kind: "t", id, done: true });
      await toggleGoalTaskAction(id, true);
    });

  const paused = g.status === "PAUSED";
  const complete = g.status === "COMPLETED" || g.progress >= 100;
  const late = g.daysLeft !== null && g.daysLeft < 0 && !complete;

  return (
    <article className="nova-rise nova-panel nova-lift flex flex-col p-6 md:p-7" style={{ animationDelay: `${index * 80}ms` }}>
      <header className="flex items-start gap-6">
        <Ring value={g.progress} done={complete} />
        <div className="min-w-0 flex-1">
          <p className="eyebrow">
            {complete ? tx("تحقق") : paused ? tx("موقوف مؤقتاً") : g.targetDate ? (late ? tx("متأخر {v1} يوم", { v1: -(g.daysLeft ?? 0) }) : tx("باقي {daysLeft} يوم", { daysLeft: g.daysLeft ?? 0 })) : tx("بدون موعد")}
            {g.targetDate && !complete ? ` · ${fmt(g.targetDate, loc)}` : ""}
          </p>
          <h2 className="mt-2 text-2xl font-light leading-snug">{g.title}</h2>
          {g.why && <p className="mt-2 line-clamp-2 text-sm font-light italic text-muted">«{g.why}»</p>}
        </div>
        {!complete && (
          <button
            type="button"
            onClick={() => start(() => setGoalStatusAction(g.id, paused ? "ACTIVE" : "PAUSED"))}
            className="shrink-0 text-xs text-faint transition-colors hover:text-foreground"
          >
            {paused ? tx("كمّل") : tx("وقّف")}
          </button>
        )}
      </header>

      {g.milestones.length > 0 && (
        <ol className="mt-7">
          {g.milestones.map((m, i) => {
            const isNext = !m.done && g.milestones.findIndex((x) => !x.done) === i;
            return (
              <li key={m.id} className="border-b border-line last:border-0">
                <button
                  type="button"
                  onClick={() => toggleM(m.id, !m.done)}
                  aria-pressed={m.done}
                  aria-label={`${m.done ? tx("رجّع") : tx("خلّص")}: ${m.title}`}
                  className="group flex w-full items-center gap-4 py-4 text-start"
                >
                  <span
                    className={`grid size-[18px] shrink-0 place-items-center rounded-full border transition-all duration-500 ${
                      m.done ? "border-accent bg-accent text-accent-ink" : isNext ? "border-accent" : "border-line-strong group-hover:border-muted"
                    }`}
                  >
                    {m.done ? <Check className="size-3" strokeWidth={2.2} aria-hidden /> : isNext ? <span className="nova-orb size-1.5 rounded-full bg-accent" /> : null}
                  </span>
                  <span className={`min-w-0 flex-1 truncate text-[15px] transition-colors duration-500 ${m.done ? "text-faint line-through decoration-faint" : isNext ? "text-foreground" : "text-muted"}`}>{m.title}</span>
                  {m.dueDate && <span className="shrink-0 text-xs tabular-nums text-faint">{fmt(m.dueDate, loc)}</span>}
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {g.tasks.open.length > 0 && (
        <div className="mt-6">
          <p className="eyebrow border-b border-line pb-3">
            {tx("الخطوات الجاية · {done}/{total}", { done: g.tasks.done, total: g.tasks.total })}
          </p>
          <ul>
            {g.tasks.open.map((t) => (
              <li key={t.id} className="border-b border-line last:border-0">
                <button type="button" onClick={() => doneTask(t.id)} className="group flex w-full items-center gap-4 py-3.5 text-start text-sm text-muted transition-colors hover:text-foreground">
                  <span className="size-[14px] shrink-0 rounded-full border border-line-strong transition-colors group-hover:border-accent" />
                  <span className="min-w-0 flex-1 truncate">{t.title}</span>
                  {t.due && <span className="shrink-0 text-xs text-faint">{fmt(t.due, loc)}</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Link
        href={`/chat?q=${encodeURIComponent(tx("شو الخطوة الجاية لهدف «{title}»؟", { title: g.title }))}`}
        className="group mt-6 inline-flex w-fit items-center gap-2 text-xs text-faint transition-colors hover:text-accent"
      >
        {tx("اسأل Oplex عن الخطوة الجاية")} <Arrow className="" />
      </Link>
    </article>
  );
}

/** Hairline progress ring. */
function Ring({ value, done }: { value: number; done: boolean }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid size-16 shrink-0 place-items-center">
      <svg viewBox="0 0 60 60" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="30" cy="30" r={r} fill="none" strokeWidth="1.5" className="stroke-line-strong" />
        <circle
          cx="30"
          cy="30"
          r={r}
          fill="none"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.min(value, 100) / 100)}
          className={`transition-[stroke-dashoffset] duration-1000 ease-out ${done ? "stroke-foreground" : "stroke-accent"}`}
        />
      </svg>
      <span className="text-sm font-light tabular-nums">{value}%</span>
    </div>
  );
}

export function EmptyGoals() {
  const tx = useT();
  const examples = [tx("بدي أتعلم سباحة بشهرين"), tx("بدي أخلص مشروع التخرج قبل آخر الفصل"), tx("بدي أقرأ 6 كتب هالسنة")];
  return (
    <div className="flex flex-col gap-6">
      <EmptyState icon={<Target strokeWidth={1.4} />} title={tx("لسا ما في أهداف.")} hint={tx("احكي لـ Oplex شو بدك توصل له، وهو بيقسمه لمراحل وبيحطلك أول الخطوات بجدولك.")} />
      <ul className="nova-panel divide-y divide-line overflow-hidden">
        {examples.map((e) => (
          <li key={e}>
            <Link href={`/chat?q=${encodeURIComponent(e)}`} className="nova-row group flex items-center justify-between px-5 py-4 text-[15px] text-muted transition-colors hover:text-foreground">
              {e}
              <Arrow className="text-faint group-hover:text-accent" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
