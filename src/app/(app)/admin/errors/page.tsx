import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Bug } from "lucide-react";
import { requireAdminPage } from "@/server/admin/guard";
import { ERROR_SOURCES, errorStats, listErrors } from "@/server/admin/errors";
import { PageHero } from "@/components/shell/page-kit";
import { ClearErrors, ErrorRowActions } from "@/components/admin/error-controls";
import { ago, n0, when } from "@/components/admin/format";

export const metadata: Metadata = { title: "الأخطاء · الإدارة" };

const SOURCE_LABEL: Record<string, string> = { SERVER: "السيرفر", AI: "الذكاء الاصطناعي", CLIENT: "المتصفح", EMAIL: "الإيميل", STORAGE: "التخزين", SYSTEM: "النظام" };

export default function ErrorsPage({ searchParams }: PageProps<"/admin/errors">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-3xl bg-surface/60" />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

const chip = (on: boolean) => `rounded-full border px-4 py-1.5 text-[13px] font-light transition-colors ${on ? "border-accent/50 bg-accent/15 text-foreground" : "border-line text-muted hover:border-line-strong hover:text-foreground"}`;

async function Content({ searchParams }: { searchParams: PageProps<"/admin/errors">["searchParams"] }) {
  await requireAdminPage();
  const sp = await searchParams;
  const source = typeof sp.src === "string" && ERROR_SOURCES.includes(sp.src as never) ? sp.src : undefined;
  const show = sp.show === "all" ? "all" : "open";
  const q = typeof sp.q === "string" ? sp.q.slice(0, 80) : "";
  const [rows, stats] = await Promise.all([listErrors({ source, show, q }), errorStats()]);
  const href = (o: { src?: string | null; show?: string; q?: string }) => {
    const p = new URLSearchParams();
    const s = o.src === undefined ? source : o.src;
    if (s) p.set("src", s);
    if ((o.show ?? show) === "all") p.set("show", "all");
    const query = o.q === undefined ? q : o.q;
    if (query) p.set("q", query);
    return `/admin/errors${p.size ? `?${p}` : ""}`;
  };

  return (
    <>
      <PageHero icon={<Bug strokeWidth={1.5} />} eyebrow="الأخطاء" title="سجل الأخطاء" subtitle="كل شي انكسر بالموقع أو مع الذكاء الاصطناعي. المشكلة المتكررة بتظهر سطر واحد وعدّاد. بتنمسح لحالها بعد 30 يوم." />

      <section aria-label="ملخص" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="nova-item nova-panel p-5">
          <p className="eyebrow">مشاكل مفتوحة</p>
          <p className={`mt-2.5 text-2xl font-light tabular-nums ${stats.open ? "text-danger" : ""}`}>{n0(stats.open)}</p>
        </div>
        <div className="nova-item nova-panel p-5">
          <p className="eyebrow">أخطاء آخر 24 ساعة</p>
          <p className="mt-2.5 text-2xl font-light tabular-nums">{n0(stats.day)}</p>
        </div>
        {(["AI", "SERVER"] as const).map((s) => (
          <div key={s} className="nova-item nova-panel p-5">
            <p className="eyebrow">{SOURCE_LABEL[s]} (مفتوحة)</p>
            <p className="mt-2.5 text-2xl font-light tabular-nums">{n0(stats.bySource[s]?.problems ?? 0)}</p>
            <p className="mt-1 text-[12px] font-light text-faint">{n0(stats.bySource[s]?.times ?? 0)} مرة</p>
          </div>
        ))}
      </section>

      <section className="mt-8 flex flex-wrap items-center justify-between gap-4" aria-label="فلترة">
        <div className="flex flex-wrap gap-2">
          <Link href={href({ src: null })} className={chip(!source)} scroll={false}>الكل</Link>
          {ERROR_SOURCES.map((s) => (
            <Link key={s} href={href({ src: s })} className={chip(source === s)} scroll={false}>
              {SOURCE_LABEL[s]}
              {stats.bySource[s] ? <span className="ms-1.5 text-faint">{stats.bySource[s].problems}</span> : null}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={href({ show: "open" })} className={chip(show === "open")} scroll={false}>المفتوحة</Link>
          <Link href={href({ show: "all" })} className={chip(show === "all")} scroll={false}>مع المحلولة</Link>
        </div>
      </section>

      <form action="/admin/errors" className="mt-4 flex gap-3">
        {source && <input type="hidden" name="src" value={source} />}
        {show === "all" && <input type="hidden" name="show" value="all" />}
        <input name="q" defaultValue={q} placeholder="دوّر بنص الخطأ أو المسار…" aria-label="بحث" className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-background/40 px-4 text-[14px] font-light outline-none transition-[border-color] focus:border-accent/50" />
      </form>

      <section className="mt-6" aria-label="الأخطاء">
        {rows.length === 0 ? (
          <p className="nova-panel px-6 py-10 text-center text-[14px] font-light text-muted">{q || source ? "ما في نتائج بهالفلتر." : "ولا خطأ مفتوح. كل شي شغّال."}</p>
        ) : (
          <ul className="nova-panel divide-y divide-line">
            {rows.map((e) => (
              <li key={e.id}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4 text-[13.5px] font-light [&::-webkit-details-marker]:hidden">
                    <span className={`size-2 shrink-0 rounded-full ${e.resolved ? "bg-accent/50" : e.level === "ERROR" ? "bg-danger" : "bg-faint"}`} aria-label={e.level === "ERROR" ? "خطأ" : "تحذير"} />
                    <span className="shrink-0 rounded-full border border-line px-2.5 py-0.5 text-[11.5px] text-muted">{SOURCE_LABEL[e.source] ?? e.source}</span>
                    <span dir="auto" className={`min-w-0 flex-1 break-words ${e.resolved ? "text-faint line-through decoration-faint/50" : ""}`}>{e.message}</span>
                    <span className="shrink-0 text-[12px] tabular-nums text-faint">×{n0(e.count)}</span>
                    <span className="shrink-0 text-[12px] text-faint">{ago(e.lastAt)}</span>
                  </summary>
                  <div className="space-y-4 border-t border-line/60 bg-foreground/[0.02] px-5 py-5 text-[13px] font-light">
                    <dl className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
                      <div><dt className="text-faint">أول مرة</dt><dd>{when(e.firstAt)}</dd></div>
                      <div><dt className="text-faint">آخر مرة</dt><dd>{when(e.lastAt)}</dd></div>
                      {e.path && <div><dt className="text-faint">الصفحة / المسار</dt><dd dir="ltr" className="break-all">{e.path}</dd></div>}
                      {e.userId && <div><dt className="text-faint">آخر مستخدم تأثّر</dt><dd><Link href={`/admin/users/${e.userId}`} className="text-accent underline decoration-accent/30 underline-offset-4">فتح الحساب</Link></dd></div>}
                    </dl>
                    {e.detail ? <pre dir="ltr" className="overflow-x-auto rounded-xl bg-background/60 p-3 text-[12px] leading-6">{JSON.stringify(e.detail, null, 2)}</pre> : null}
                    {e.stack && <pre dir="ltr" className="max-h-72 overflow-auto rounded-xl bg-background/60 p-3 text-[11.5px] leading-5 text-muted">{e.stack}</pre>}
                    <ErrorRowActions id={e.id} resolved={e.resolved} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
        {rows.length > 0 && (
          <div className="mt-5">
            <ClearErrors />
          </div>
        )}
      </section>
    </>
  );
}
