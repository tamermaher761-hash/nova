import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LifeBuoy } from "lucide-react";
import { requireAdminPage } from "@/server/admin/guard";
import { adminCounts, adminList } from "@/server/support/service";
import { PageHero } from "@/components/shell/page-kit";
import { SupportReply } from "@/components/admin/support-reply";
import { ago, n0, when } from "@/components/admin/format";

export const metadata: Metadata = { title: "الدعم · الإدارة" };

const TABS = [
  ["OPEN", "بانتظار ردّك"],
  ["ANSWERED", "رديت عليها"],
  ["CLOSED", "مسكّرة"],
  ["ALL", "الكل"],
] as const;
const CAT: Record<string, string> = { billing: "الدفع", bug: "مشكلة", idea: "اقتراح", account: "حساب", other: "غير ذلك" };

export default function SupportAdminPage({ searchParams }: PageProps<"/admin/support">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-3xl bg-surface/60" />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/admin/support">["searchParams"] }) {
  await requireAdminPage();
  const sp = await searchParams;
  const status = typeof sp.s === "string" && TABS.some(([v]) => v === sp.s) ? sp.s : "OPEN";
  const [counts, list] = await Promise.all([adminCounts(), adminList(status)]);
  return (
    <>
      <PageHero icon={<LifeBuoy strokeWidth={1.5} />} eyebrow="الدعم" title="رسائل المستخدمين" subtitle="اللي بيكتبوه من صفحة الدعم بيجي هون. لما ترد بيوصلهم إشعار وبيظهر الرد بنفس المحادثة." chips={[{ text: `${n0(counts.open)} بانتظار ردّك`, tone: counts.open ? "accent" : "plain" }, { text: `${n0(counts.answered)} رديت عليها` }, { text: `${n0(counts.closed)} مسكّرة` }]} />

      <nav aria-label="تصفية" className="mb-6 flex flex-wrap gap-2">
        {TABS.map(([v, l]) => (
          <Link key={v} href={`/admin/support?s=${v}`} aria-current={status === v ? "page" : undefined} className="rounded-full border border-line px-4 py-1.5 text-[13px] font-light text-muted transition-colors hover:text-foreground aria-[current=page]:border-accent/40 aria-[current=page]:text-foreground">
            {l}
          </Link>
        ))}
      </nav>

      {list.length === 0 ? (
        <p className="nova-panel px-6 py-10 text-center text-[14px] font-light text-muted">ما في شي هون.</p>
      ) : (
        <ul className="space-y-3">
          {list.map((t) => (
            <li key={t.id} className="nova-panel overflow-hidden">
              <details className="group" open={status === "OPEN" && list.length <= 3}>
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0">
                    <span className="block truncate text-[14.5px]">{t.subject}</span>
                    <span className="mt-0.5 block text-[12px] font-light text-faint">
                      <span dir="ltr">{t.user.email}</span> · {CAT[t.category] ?? t.category} · {ago(t.updatedAt)}
                    </span>
                  </span>
                  <span className={`shrink-0 rounded-full border px-3 py-1 text-[12px] font-light ${t.status === "OPEN" ? "border-accent/40 text-foreground" : "border-line text-muted"}`}>{t.status === "OPEN" ? "بانتظار ردّك" : t.status === "ANSWERED" ? "رديت" : "مسكّرة"}</span>
                </summary>
                <div className="border-t border-line px-5 py-5">
                  <ul className="space-y-3">
                    {t.messages.map((m) => (
                      <li key={m.id} className={`max-w-[88%] rounded-2xl px-4 py-3 text-[14px] font-light leading-7 ${m.fromStaff ? "ms-auto border border-accent/25 bg-accent/[0.07]" : "me-auto bg-foreground/[0.05]"}`}>
                        <p className="mb-1 text-[11.5px] text-faint">
                          {m.fromStaff ? "إنت" : t.user.name} · {when(m.at)}
                        </p>
                        <p className="whitespace-pre-wrap break-words">{m.body}</p>
                      </li>
                    ))}
                  </ul>
                  <SupportReply id={t.id} closed={t.status === "CLOSED"} />
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
