import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Banknote, ShieldCheck } from "lucide-react";
import { requireAdminPage } from "@/server/admin/guard";
import { adminOverview } from "@/server/billing/admin";
import { PageHero } from "@/components/shell/page-kit";
import { ReceiptLink } from "@/components/admin/receipt-link";
import { DecideButtons, GrantForm } from "@/components/admin/admin-actions";

export const metadata: Metadata = { title: "الإدارة" };

const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const n0 = (n: number) => n.toLocaleString("en-US");

export default function AdminPage() {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-3xl bg-surface/60" />}>
      <Content />
    </Suspense>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "good" | "bad" }) {
  return (
    <div className="nova-item nova-panel nova-lift p-5">
      <p className="eyebrow">{label}</p>
      <p className={`mt-3 text-3xl font-light tabular-nums ${tone === "good" ? "text-accent" : tone === "bad" ? "text-danger" : ""}`}>{value}</p>
      {hint && <p className="mt-1.5 text-[12.5px] font-light text-faint">{hint}</p>}
    </div>
  );
}

async function Content() {
  await requireAdminPage();
  const o = await adminOverview();
  const max = Math.max(0.01, ...o.days.flatMap((d) => [d.revenue, d.cost]));

  return (
    <>
      <PageHero icon={<ShieldCheck strokeWidth={1.5} />} eyebrow="الإدارة" title="الإيرادات مقابل التكلفة" subtitle="آخر 30 يوم. التكلفة تقدير من عدد التوكنات × أسعار COST_IN/OUT_PER_MTOK بملف .env." />

      <section aria-label="ملخص" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="إيراد آخر 30 يوم" value={usd(o.revenue30d)} hint={`المجموع الكلي ${usd(o.revenueTotal)}`} />
        <Stat label="تكلفة الذكاء (30 يوم)" value={usd(o.aiCost30d)} hint={`منها ${usd(o.freeCost30d)} لناس ما دفعوا`} />
        <Stat label="الربح التقديري" value={usd(o.marginUsd)} tone={o.marginUsd >= 0 ? "good" : "bad"} hint={o.revenue30d ? `هامش ${Math.round((o.marginUsd / o.revenue30d) * 100)}%` : "لسا ما في إيراد"} />
        <Stat label="اشتراك شهري متكرر" value={usd(o.mrrUsd)} hint={`${n0(o.proActive)} مشترك Pro فعّال`} />
        <Stat label="المستخدمين" value={n0(o.users)} hint={`+${n0(o.newUsers7d)} هالأسبوع`} />
        <Stat label="نسبة Pro" value={o.users ? `${((o.proActive / o.users) * 100).toFixed(1)}%` : "0%"} hint="من كل المسجّلين" />
      </section>

      <section className="nova-panel mt-8 p-6" aria-label="آخر 14 يوم">
        <div className="flex items-center justify-between">
          <h2 className="eyebrow">آخر 14 يوم: إيراد (بنفسجي) مقابل تكلفة (رمادي)</h2>
          <span className="flex items-center gap-4 text-[11.5px] font-light text-faint">
            <span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-accent" /> إيراد</span>
            <span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-foreground/40" /> تكلفة</span>
          </span>
        </div>
        <div className="mt-6 flex h-36 items-end gap-2" dir="ltr">
          {o.days.map((d, i) => (
            <div key={d.date} className="group flex h-full flex-1 items-end justify-center gap-0.5" title={`${d.date} · إيراد ${usd(d.revenue)} · تكلفة ${usd(d.cost)}`}>
              <div className="nova-bar w-full max-w-3 rounded-t bg-gradient-to-t from-accent/40 to-accent/90" style={{ height: `${Math.max(2, (d.revenue / max) * 100)}%`, ["--i" as string]: i }} />
              <div className="nova-bar w-full max-w-3 rounded-t bg-foreground/30" style={{ height: `${Math.max(2, (d.cost / max) * 100)}%`, ["--i" as string]: i }} />
            </div>
          ))}
        </div>
      </section>

      <section className="mt-8" aria-label="طلبات الدفع">
        <h2 className="mb-4 flex items-center gap-2.5 text-xl font-light">
          <Banknote className="size-5 text-accent" strokeWidth={1.5} aria-hidden /> طلبات بانتظار التأكيد ({o.pending.length})
        </h2>
        {o.pending.length === 0 ? (
          <p className="nova-panel px-6 py-8 text-center text-[14.5px] font-light text-muted">ما في طلبات. لما حدا يسجّل طلب بتلاقيه هون، تأكد من التحويل وبعدين فعّله.</p>
        ) : (
          <ul className="nova-panel divide-y divide-line overflow-hidden">
            {o.pending.map((r) => (
              <li key={r.id} className="nova-row flex flex-wrap items-center justify-between gap-4 px-5 py-4 md:px-6">
                <ReceiptLink id={r.id} has={Boolean(r.receiptId)} />
                <div className="min-w-0 flex-1">
                  <p className="text-[15px]">
                    {r.label} · <span className="tabular-nums text-accent">{usd(r.amountUsd)}</span>
                  </p>
                  <p dir="ltr" className="mt-1 truncate text-start text-[12.5px] font-light text-muted">
                    {r.name} · {r.email}
                  </p>
                  <p className="mt-1 text-[12.5px] font-light text-faint">
                    فاتورة {r.reference ?? "—"} · {new Date(r.createdAt).toLocaleString("ar-u-nu-latn", { dateStyle: "medium", timeStyle: "short" })}
                  </p>
                </div>
                <DecideButtons id={r.id} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="nova-panel mt-8 p-6" aria-label="هدية أو تفعيل يدوي">
        <h2 className="mb-5 text-xl font-light">تفعيل يدوي أو هدية</h2>
        <GrantForm />
      </section>

      <section className="mt-8" aria-label="الأكثر استهلاكاً">
        <h2 className="mb-4 text-xl font-light">الأكثر استهلاكاً (30 يوم)</h2>
        <div className="nova-panel nova-scroll overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm tabular-nums">
            <thead className="text-faint">
              <tr className="[&>th]:px-5 [&>th]:py-3 [&>th]:text-start [&>th]:font-light">
                <th>الإيميل</th>
                <th>الباقة</th>
                <th>رسائل</th>
                <th>توكنات</th>
                <th>التكلفة</th>
                <th>دفع</th>
                <th>رصيد مشترى</th>
              </tr>
            </thead>
            <tbody>
              {o.people.map((p) => (
                <tr key={p.id} className="border-t border-line transition-colors hover:bg-foreground/[0.025] [&>td]:px-5 [&>td]:py-3">
                  <td dir="ltr" className="text-start font-light"><Link href={`/admin/users/${p.id}`} className="underline-offset-4 hover:text-accent hover:underline">{p.email}</Link></td>
                  <td>{p.plan === "PRO" ? <span className="rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] text-accent">PRO</span> : <span className="text-faint">مجاني</span>}</td>
                  <td>{n0(p.messages30d)}</td>
                  <td>{n0(p.tokens30d)}</td>
                  <td className={p.cost30d > p.paidUsd ? "text-danger" : ""}>{usd(p.cost30d)}</td>
                  <td>{usd(p.paidUsd)}</td>
                  <td>{n0(p.packCredits)}</td>
                </tr>
              ))}
              {o.people.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center font-light text-muted">لسا ما في استهلاك مسجّل.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
