import type { Metadata } from "next";
import { Suspense } from "react";
import { DateTime } from "luxon";
import { requireUserContext } from "@/server/auth/context";
import { usageOverview, type Totals } from "@/server/services/usage.service";
import { Gauge } from "lucide-react";
import { EmptyState, PageHero } from "@/components/shell/page-kit";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("الاستهلاك") };
}

const n = (x: number) => x.toLocaleString("en-US");

export default async function UsagePage() {
  const tx = await getT();
  return (
    <main className="mx-auto w-full max-w-3xl px-6 pb-24 pt-12 md:px-12 md:pt-20">
      <PageHero icon={<Gauge strokeWidth={1.5} />} eyebrow={tx("الاستهلاك")} title={tx("كم توكن بتاكل Oplex")} subtitle={tx("أرقام بس، ما منخزّن نص رسائلك. المخزّن (cached) أرخص وما بيحسب على حد الدقيقة.")} />
      <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-surface" />}>
        <Content />
      </Suspense>
    </main>
  );
}

async function Card({ label, t }: { label: string; t: Totals }) {
  const tx = await getT();
  return (
    <div className="nova-item nova-panel nova-lift p-6">
      <p className="eyebrow mb-3">{label}</p>
      <p className="text-3xl font-light tabular-nums">{n(t.total)}</p>
      <p className="mt-1 text-sm font-light text-muted">
        {tx("{m} رسالة · {r} طلب", { m: n(t.messages), r: n(t.requests) })}
      </p>
      <dl className="mt-4 grid grid-cols-2 gap-y-1 text-sm tabular-nums">
        <dt className="text-muted">{tx("معدل الرسالة")}</dt>
        <dd>{n(t.avgPerMessage)}</dd>
        <dt className="text-muted">{tx("غير مخزّن")}</dt>
        <dd>{n(t.uncached)}</dd>
        <dt className="text-muted">{tx("مخزّن")}</dt>
        <dd>
          {n(t.cached)} ({t.cachePct}%)
        </dd>
        <dt className="text-muted">{tx("ردود")}</dt>
        <dd>{n(t.output)}</dd>
      </dl>
    </div>
  );
}

async function Content() {
  const tx = await getT();
  const ctx = await requireUserContext();
  const u = await usageOverview(ctx.userId, ctx.timezone);
  if (!u.month.requests && !u.turns.length) return <EmptyState icon={<Gauge strokeWidth={1.4} />} title={tx("لسا ما في استهلاك مسجّل.")} hint={tx("ابعت رسالة لـ Oplex وبترجع الأرقام هون.")} />;
  const max = Math.max(1, ...u.days.map((d) => d.total));
  return (
    <div className="flex flex-col gap-14">
      <div className="grid gap-4 md:grid-cols-3">
        <Card label={tx("اليوم")} t={u.today} />
        <Card label={tx("آخر 7 أيام")} t={u.week} />
        <Card label={tx("هالشهر")} t={u.month} />
      </div>

      <section className="nova-panel p-6">
        <h2 className="eyebrow mb-6">{tx("آخر 14 يوم")}</h2>
        <div className="flex h-32 items-end gap-1.5" dir="ltr">
          {u.days.map((d, i) => (
            <div key={d.date} className="group flex h-full flex-1 flex-col justify-end" title={tx("{date}: {v2} توكن · {messages} رسالة", { date: d.date, v2: n(d.total), messages: d.messages })}>
              <div className="nova-bar w-full rounded-t-md bg-gradient-to-t from-accent/40 to-accent/90 transition-[filter] group-hover:brightness-125" style={{ height: `${Math.max(2, (d.total / max) * 100)}%`, ["--i" as string]: i }} />
            </div>
          ))}
        </div>
        <div className="mt-2 flex justify-between text-xs text-muted" dir="ltr">
          <span>{u.days[0].date.slice(5)}</span>
          <span>{u.days[u.days.length - 1].date.slice(5)}</span>
        </div>
      </section>

      <section className="nova-panel p-6">
        <h2 className="eyebrow mb-6">{tx("آخر الرسائل (كل رسالة بكل طلباتها)")}</h2>
        <div className="nova-scroll overflow-x-auto">
          <table className="w-full min-w-[34rem] text-sm tabular-nums">
            <thead className="text-muted">
              <tr className="[&>th]:pb-3 [&>th]:text-start [&>th]:font-light">
                <th>{tx("الوقت")}</th>
                <th>{tx("المجموع")}</th>
                <th>{tx("غير مخزّن")}</th>
                <th>{tx("مخزّن")}</th>
                <th>{tx("ردود")}</th>
                <th>{tx("طلبات")}</th>
                <th>{tx("أدوات")}</th>
              </tr>
            </thead>
            <tbody>
              {u.turns.map((t) => (
                <tr key={t.turnId} className="border-t border-line transition-colors hover:bg-foreground/[0.025] [&>td]:py-2.5">
                  <td className="text-muted">{DateTime.fromISO(t.at).setZone(ctx.timezone).toFormat("MM-dd HH:mm")}</td>
                  <td>{n(t.total)}</td>
                  <td>{n(t.uncached)}</td>
                  <td>{n(t.cached)}</td>
                  <td>{n(t.output)}</td>
                  <td>
                    {t.requests}
                    {t.background ? <span className="text-muted"> +{t.background}</span> : null}
                  </td>
                  <td>{t.toolCalls}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted">{tx("«+N» = طلبات تعلّم بالخلفية (ذاكرة، أسلوب، ملخص) نتجت عن نفس الرسالة.")}</p>
      </section>
    </div>
  );
}
