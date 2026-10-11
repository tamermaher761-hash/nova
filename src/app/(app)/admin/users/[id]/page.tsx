import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ArrowRight, UserRound } from "lucide-react";
import { requireAdminPage } from "@/server/admin/guard";
import { userDetail } from "@/server/admin/users";
import { isAdminEmail } from "@/server/billing/plans";
import { PageHero } from "@/components/shell/page-kit";
import { UserControls } from "@/components/admin/user-controls";
import { GrantForm } from "@/components/admin/admin-actions";
import { ago, n0, usd, when } from "@/components/admin/format";

export const metadata: Metadata = { title: "حساب · الإدارة" };

export default function UserPage({ params }: PageProps<"/admin/users/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-3xl bg-surface/60" />}>
      <Content params={params} />
    </Suspense>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="nova-item nova-panel p-5">
      <p className="eyebrow">{label}</p>
      <p className="mt-2.5 text-2xl font-light tabular-nums">{value}</p>
    </div>
  );
}

async function Content({ params }: { params: PageProps<"/admin/users/[id]">["params"] }) {
  await requireAdminPage();
  const { id } = await params;
  const d = await userDetail(id);
  if (!d) notFound();
  const u = d.user;

  return (
    <>
      <Link href="/admin/users" className="mb-6 inline-flex items-center gap-2 text-[13px] font-light text-muted transition-colors hover:text-foreground">
        <ArrowRight className="size-4" aria-hidden /> كل المستخدمين
      </Link>
      <PageHero
        icon={<UserRound strokeWidth={1.5} />}
        eyebrow={u.verified ? "إيميل موثّق" : "إيميل غير موثّق"}
        title={u.name}
        subtitle={u.email}
        chips={[
          { text: d.plan === "PRO" ? `Pro لحد ${new Date(d.proUntil!).toLocaleDateString("ar-u-nu-latn", { dateStyle: "medium" })}` : "مجاني", tone: d.plan === "PRO" ? "accent" : "plain" },
          { text: `انضم ${ago(u.createdAt)}` },
          { text: `آخر نشاط ${ago(d.lastActive)}` },
          ...(u.suspendedAt ? [{ text: `موقوف${u.suspendedReason ? `: ${u.suspendedReason}` : ""}`, tone: "danger" as const }] : []),
        ]}
      />

      <section aria-label="أرقام" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Fact label="رسائل" value={n0(d.counts.messages)} />
        <Fact label="محادثات" value={n0(d.counts.conversations)} />
        <Fact label="مهام · أهداف · ذكريات" value={`${n0(d.counts.tasks)} · ${n0(d.counts.goals)} · ${n0(d.counts.memories)}`} />
        <Fact label="رصيد مشترى" value={n0(d.packCredits)} />
        <Fact label="طلبات للذكاء (30 يوم)" value={n0(d.tokens30d.requests)} />
        <Fact label="توكنات (30 يوم)" value={n0(d.tokens30d.total)} />
        <Fact label="الرصيد الأعلى للفترة" value={n0(d.dailyLimit)} />
        <Fact label="استهلاك آخر فترة" value={d.days[0] ? `${n0(d.days[0].used)} (${d.days[0].day})` : "—"} />
      </section>

      <section className="nova-panel mt-8 p-6" aria-label="تحكّم">
        <h2 className="mb-5 text-xl font-light">تحكّم</h2>
        <UserControls id={u.id} email={u.email} plan={d.plan} packCredits={d.packCredits} suspended={Boolean(u.suspendedAt)} isAdmin={isAdminEmail(u.email)} />
      </section>

      <section className="nova-panel mt-8 p-6" aria-label="هدية أو تفعيل">
        <h2 className="mb-5 text-xl font-light">أيام Pro أو رصيد لهذا الحساب</h2>
        <GrantForm email={u.email} />
      </section>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <section aria-label="المدفوعات">
          <h2 className="mb-4 text-xl font-light">الدفع</h2>
          <div className="nova-panel divide-y divide-line">
            {d.events.length === 0 && d.requests.length === 0 && <p className="px-5 py-8 text-center text-[14px] font-light text-muted">ما في دفعات ولا طلبات.</p>}
            {d.requests.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-3 px-5 py-3 text-[13.5px] font-light">
                <span className="min-w-0 truncate">
                  طلب {r.kind} · {usd(r.amountUsd)} · {r.method ?? "—"}
                  {r.reference ? ` · ${r.reference}` : ""}
                </span>
                <span className={`shrink-0 ${r.status === "APPROVED" ? "text-accent" : r.status === "REJECTED" ? "text-danger" : "text-muted"}`}>{r.status === "APPROVED" ? "اتفعّل" : r.status === "REJECTED" ? "انرفض" : "بالانتظار"}</span>
              </div>
            ))}
            {d.events.map((e) => (
              <div key={e.id} className="flex items-center justify-between gap-3 px-5 py-3 text-[13.5px] font-light text-muted">
                <span className="min-w-0 truncate">
                  {e.kind === "gift" ? "هدية" : e.kind === "pro_month" ? "Pro" : "رصيد"}
                  {e.days ? ` +${e.days} يوم` : ""}
                  {e.credits ? ` +${n0(e.credits)} رصيد` : ""} · {e.source}
                </span>
                <span className="shrink-0 tabular-nums">
                  {usd(e.amountUsd)} · {ago(e.at)}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section aria-label="الأجهزة">
          <h2 className="mb-4 text-xl font-light">آخر الأجهزة</h2>
          <div className="nova-panel divide-y divide-line">
            {d.sessions.length === 0 && <p className="px-5 py-8 text-center text-[14px] font-light text-muted">ما في جلسات.</p>}
            {d.sessions.map((s) => (
              <div key={s.id} className="px-5 py-3 text-[13px] font-light">
                <p dir="ltr" className="truncate text-start text-muted">
                  {s.agent ?? "—"}
                </p>
                <p className="mt-1 text-faint">
                  {s.ip ?? "—"} · {when(s.at)} {s.live ? "· شغّالة" : ""}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
