import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DateTime } from "luxon";
import { ChevronLeft, ChevronRight, Wallet } from "lucide-react";
import { requireUserContext } from "@/server/auth/context";
import { listExpenses, monthRange, summarize } from "@/server/services/expense.service";
import { listIngestTokens } from "@/server/expenses/ingest";
import { PageHero, EmptyState } from "@/components/shell/page-kit";
import { Panel } from "@/components/settings/ui";
import { AddExpense } from "@/components/expenses/add-expense";
import { ExpenseList } from "@/components/expenses/expense-list";
import { MonthSummary } from "@/components/expenses/month-summary";
import { SmsPanel } from "@/components/expenses/sms-panel";
import { getT, getLocale } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("المصاريف") };
}

export default async function ExpensesPage({ searchParams }: PageProps<"/expenses">) {
  const t = await getT();
  return (
    <main className="mx-auto w-full max-w-5xl px-6 pb-24 pt-12 md:px-12 md:pt-20">
      <PageHero icon={<Wallet strokeWidth={1.5} />} eyebrow={t("المصاريف")} title={t("وين بتروح فلوسك.")} subtitle={t("سجّلها بالكتابة، أو احكي لـ Oplex، أو خلّي رسائل البنك تنضاف لحالها.")} />
      <Suspense fallback={<div className="h-72 animate-pulse rounded-3xl bg-surface/60" />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/expenses">["searchParams"] }) {
  const t = await getT();
  const locale = await getLocale();
  const ctx = await requireUserContext();
  const sp = await searchParams;
  const today = DateTime.now().setZone(ctx.timezone);
  const asked = typeof sp.m === "string" && /^\d{4}-\d{2}$/.test(sp.m) ? sp.m : null;
  const month = asked && DateTime.fromFormat(asked, "yyyy-MM").isValid ? asked : today.toFormat("yyyy-MM");
  const here = DateTime.fromFormat(month, "yyyy-MM", { zone: ctx.timezone });
  const { from, to } = monthRange(month, ctx.timezone);
  const prev = monthRange(here.minus({ months: 1 }).toFormat("yyyy-MM"), ctx.timezone);
  const [items, summary, before, tokens] = await Promise.all([listExpenses(ctx, { from, to, limit: 300 }), summarize(ctx, from, to), summarize(ctx, prev.from, prev.to), listIngestTokens(ctx.userId)]);
  const isNow = month === today.toFormat("yyyy-MM");
  const prevMonth = here.minus({ months: 1 }).toFormat("yyyy-MM");
  const nextMonth = here.plus({ months: 1 }).toFormat("yyyy-MM");
  const Prev = locale === "ar" ? ChevronRight : ChevronLeft;
  const Next = locale === "ar" ? ChevronLeft : ChevronRight;
  const arrow = "grid size-10 place-items-center rounded-full border border-line text-muted transition-colors hover:border-line-strong hover:text-foreground";

  return (
    <div className="flex flex-col gap-12">
      <div className="flex items-center justify-between gap-4">
        <Link href={`/expenses?m=${prevMonth}`} aria-label={t("الشهر الماضي")} className={arrow} scroll={false}>
          <Prev className="size-4" strokeWidth={1.6} aria-hidden />
        </Link>
        <h2 className="text-[17px] font-light">{here.setLocale(locale).toFormat("LLLL yyyy")}</h2>
        {isNow ? (
          <span className={`${arrow} opacity-30`} aria-hidden>
            <Next className="size-4" strokeWidth={1.6} />
          </span>
        ) : (
          <Link href={`/expenses?m=${nextMonth}`} aria-label={t("الشهر الجاي")} className={arrow} scroll={false}>
            <Next className="size-4" strokeWidth={1.6} aria-hidden />
          </Link>
        )}
      </div>

      <MonthSummary summary={summary} previous={Object.fromEntries(before.currencies.map((c) => [c.currency, c.spent]))} />

      <section>
        <h2 className="eyebrow mb-4">{t("أضف")}</h2>
        <Panel className="p-5 md:p-6">
          <AddExpense today={today.toFormat("yyyy-MM-dd")} />
        </Panel>
      </section>

      <section>
        <h2 className="eyebrow mb-4">{t("العمليات")}</h2>
        {items.length ? <ExpenseList items={items} today={today.toFormat("yyyy-MM-dd")} /> : <EmptyState icon={<Wallet strokeWidth={1.4} />} title={t("ما في عمليات بهالشهر.")} hint={t("أضف أول مصروف فوق، أو قول لـ Oplex «صرفت 5 دنانير قهوة».")} />}
      </section>

      <section>
        <h2 className="eyebrow mb-4">{t("رسائل البنك")}</h2>
        <Panel className="p-5 md:p-6">
          <SmsPanel tokens={tokens.map((k) => ({ id: k.id, name: k.name, createdAt: k.createdAt.toISOString(), lastUsedAt: k.lastUsedAt?.toISOString() ?? null }))} />
        </Panel>
      </section>
    </div>
  );
}
