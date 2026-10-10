import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Search, Users } from "lucide-react";
import { requireAdminPage } from "@/server/admin/guard";
import { listUsers, type UserFilter } from "@/server/admin/users";
import { PageHero } from "@/components/shell/page-kit";
import { ago, n0 } from "@/components/admin/format";

export const metadata: Metadata = { title: "المستخدمين · الإدارة" };

const FILTERS: { id: UserFilter; label: string }[] = [
  { id: "all", label: "الكل" },
  { id: "pro", label: "Pro" },
  { id: "free", label: "مجاني" },
  { id: "packs", label: "عندهم رصيد مشترى" },
  { id: "new", label: "جدد (7 أيام)" },
  { id: "suspended", label: "موقوفين" },
];
const isFilter = (v: string | undefined): v is UserFilter => FILTERS.some((f) => f.id === v);
const href = (q: string, filter: string, page = 1) => `/admin/users?${new URLSearchParams({ ...(q ? { q } : {}), ...(filter !== "all" ? { filter } : {}), ...(page > 1 ? { page: String(page) } : {}) })}`;

export default function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-3xl bg-surface/60" />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/admin/users">["searchParams"] }) {
  await requireAdminPage();
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const q = (one(sp.q) ?? "").slice(0, 80);
  const filter = isFilter(one(sp.filter)) ? (one(sp.filter) as UserFilter) : "all";
  const page = Math.max(1, Math.floor(Number(one(sp.page)) || 1));
  const { rows, total, pages } = await listUsers({ q, filter, page });

  return (
    <>
      <PageHero icon={<Users strokeWidth={1.5} />} eyebrow="المستخدمين" title="كل الناس" subtitle="ابحث بالإيميل أو الاسم، افتح أي حساب وتحكّم فيه: باقة، رصيد، إيقاف، حذف." chips={[{ text: `${n0(total)} ${filter === "all" && !q ? "حساب" : "نتيجة"}`, tone: "accent" }]} />

      <form action="/admin/users" className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1 basis-64">
          <Search className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <input name="q" defaultValue={q} dir="auto" placeholder="إيميل أو اسم أو معرّف" className="h-11 w-full rounded-full border border-line bg-background/40 pe-4 ps-11 text-[14px] font-light outline-none transition-[border-color,box-shadow] focus:border-accent/50 focus:shadow-[0_0_0_4px_rgb(165_151_255/0.08)]" />
        </div>
        {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
        <button type="submit" className="nova-cta h-11 px-6 text-[13.5px]">ابحث</button>
      </form>

      <nav aria-label="تصفية" className="mb-6 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link key={f.id} href={href(q, f.id)} aria-current={f.id === filter ? "page" : undefined} className={`rounded-full border px-4 py-1.5 text-[13px] font-light transition-colors ${f.id === filter ? "border-accent/40 bg-accent/10 text-foreground" : "border-line text-muted hover:text-foreground"}`}>
            {f.label}
          </Link>
        ))}
      </nav>

      <div className="nova-panel nova-scroll overflow-x-auto">
        <table className="w-full min-w-[46rem] text-sm tabular-nums">
          <thead className="text-faint">
            <tr className="[&>th]:px-5 [&>th]:py-3 [&>th]:text-start [&>th]:font-light">
              <th>الحساب</th>
              <th>الباقة</th>
              <th>رصيد مشترى</th>
              <th>رسائل 30 يوم</th>
              <th>آخر نشاط</th>
              <th>انضم</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id} className="border-t border-line transition-colors hover:bg-foreground/[0.025] [&>td]:px-5 [&>td]:py-3">
                <td className="max-w-[18rem]">
                  <Link href={`/admin/users/${u.id}`} className="block min-w-0">
                    <span className="block truncate text-[14.5px]">{u.name}{u.suspended && <span className="ms-2 rounded-full bg-danger/15 px-2 py-0.5 text-[10.5px] text-danger">موقوف</span>}</span>
                    <span dir="ltr" className="block truncate text-start text-[12.5px] font-light text-muted">{u.email}</span>
                  </Link>
                </td>
                <td>{u.plan === "PRO" ? <span className="rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] text-accent">PRO</span> : <span className="text-faint">مجاني</span>}</td>
                <td>{n0(u.packCredits)}</td>
                <td>{n0(u.messages30d)}</td>
                <td className="font-light text-muted">{ago(u.lastSeen)}</td>
                <td className="font-light text-muted">{ago(u.createdAt)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-5 py-10 text-center font-light text-muted">ما في نتائج.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <nav aria-label="الصفحات" className="mt-6 flex items-center justify-center gap-3 text-[13px] font-light text-muted">
          {page > 1 && <Link href={href(q, filter, page - 1)} className="nova-cta-ghost px-5 py-2">السابق</Link>}
          <span className="tabular-nums">{page} / {pages}</span>
          {page < pages && <Link href={href(q, filter, page + 1)} className="nova-cta-ghost px-5 py-2">التالي</Link>}
        </nav>
      )}
    </>
  );
}
