import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Banknote } from "lucide-react";
import { requireAdminPage } from "@/server/admin/guard";
import { listRequests } from "@/server/admin/users";
import { CATALOG, type RequestKind } from "@/server/billing/plans";
import { PageHero } from "@/components/shell/page-kit";
import { ReceiptLink } from "@/components/admin/receipt-link";
import { DecideButtons } from "@/components/admin/admin-actions";
import { usd, when } from "@/components/admin/format";

export const metadata: Metadata = { title: "الطلبات · الإدارة" };

const TABS = [
  { id: "PENDING", label: "بالانتظار" },
  { id: "APPROVED", label: "اتفعّلت" },
  { id: "REJECTED", label: "انرفضت" },
  { id: "ALL", label: "الكل" },
] as const;
type Tab = (typeof TABS)[number]["id"];
const isTab = (v: string | undefined): v is Tab => TABS.some((t) => t.id === v);
const STATUS = { PENDING: "بالانتظار", APPROVED: "اتفعّل", REJECTED: "انرفض" } as const;

export default function RequestsPage({ searchParams }: PageProps<"/admin/requests">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-3xl bg-surface/60" />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/admin/requests">["searchParams"] }) {
  await requireAdminPage();
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const tab: Tab = isTab(one(sp.status)) ? (one(sp.status) as Tab) : "PENDING";
  const page = Math.max(1, Math.floor(Number(one(sp.page)) || 1));
  const { rows, total, pages } = await listRequests(tab, page);
  const link = (status: Tab, p = 1) => `/admin/requests?status=${status}${p > 1 ? `&page=${p}` : ""}`;

  return (
    <>
      <PageHero icon={<Banknote strokeWidth={1.5} />} eyebrow="الطلبات" title="طلبات الدفع" subtitle="لما حدا بيحوّل بيسجّل طلب. تأكد من التحويل بحسابك وبعدين فعّله." chips={[{ text: `${total} طلب`, tone: "accent" }]} />

      <nav aria-label="تصفية" className="mb-6 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link key={t.id} href={link(t.id)} aria-current={t.id === tab ? "page" : undefined} className={`rounded-full border px-4 py-1.5 text-[13px] font-light transition-colors ${t.id === tab ? "border-accent/40 bg-accent/10 text-foreground" : "border-line text-muted hover:text-foreground"}`}>
            {t.label}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <p className="nova-panel px-6 py-10 text-center text-[14.5px] font-light text-muted">ما في طلبات هون.</p>
      ) : (
        <ul className="nova-panel divide-y divide-line overflow-hidden">
          {rows.map((r) => (
            <li key={r.id} className="nova-row flex flex-wrap items-center justify-between gap-4 px-5 py-4 md:px-6">
              <ReceiptLink id={r.id} has={Boolean(r.receiptId)} />
              <div className="min-w-0 flex-1">
                <p className="text-[15px]">
                  {CATALOG[r.kind as RequestKind]?.label ?? r.kind} · <span className="tabular-nums text-accent">{usd(r.amountUsd)}</span>
                  {r.status !== "PENDING" && <span className={`ms-3 text-[12.5px] ${r.status === "APPROVED" ? "text-accent" : "text-danger"}`}>{STATUS[r.status as keyof typeof STATUS]}</span>}
                </p>
                <Link href={`/admin/users/${r.userId}`} dir="ltr" className="mt-1 block truncate text-start text-[12.5px] font-light text-muted underline-offset-4 hover:text-foreground hover:underline">
                  {r.name} · {r.email}
                </Link>
                <p className="mt-1 text-[12.5px] font-light text-faint">
                  فاتورة {r.reference ?? "—"} · {when(r.at)}
                  {r.decidedAt ? ` · قرار ${when(r.decidedAt)} (${r.decidedBy})` : ""}
                </p>
                {r.note && <p className="mt-1 text-[12.5px] font-light text-muted">ملاحظة: {r.note}</p>}
              </div>
              {r.status === "PENDING" && <DecideButtons id={r.id} />}
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && (
        <nav aria-label="الصفحات" className="mt-6 flex items-center justify-center gap-3 text-[13px] font-light text-muted">
          {page > 1 && <Link href={link(tab, page - 1)} className="nova-cta-ghost px-5 py-2">السابق</Link>}
          <span className="tabular-nums">{page} / {pages}</span>
          {page < pages && <Link href={link(tab, page + 1)} className="nova-cta-ghost px-5 py-2">التالي</Link>}
        </nav>
      )}
    </>
  );
}
