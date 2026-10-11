import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Activity } from "lucide-react";
import { requireAdminPage } from "@/server/admin/guard";
import { recentAudit, systemStatus } from "@/server/admin/users";
import { PageHero } from "@/components/shell/page-kit";
import { n0, when } from "@/components/admin/format";

export const metadata: Metadata = { title: "النظام · الإدارة" };

export default function SystemPage() {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-3xl bg-surface/60" />}>
      <Content />
    </Suspense>
  );
}

const ACTIONS: Record<string, string> = {
  "request.approve": "فعّل طلب",
  "request.reject": "رفض طلب",
  grant: "منح",
  "user.suspend": "أوقف حساب",
  "user.unsuspend": "رجّع حساب",
  "user.signout_all": "سجّل خروج من كل الأجهزة",
  "user.remove_pro": "ألغى Pro",
  "user.set_credits": "عيّن الرصيد",
  "user.reset_today": "رجّع رصيد هالفترة",
  "user.delete": "حذف حساب",
  "settings.save": "حفظ الإعدادات",
  "support.reply": "رد على تذكرة دعم",
  "support.close": "سكّر تذكرة دعم",
  "ip.block": "حظر عنوان",
  "ip.unblock": "فك حظر عنوان",
};

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="nova-item nova-panel p-5">
      <p className="eyebrow">{label}</p>
      <p className="mt-2.5 text-2xl font-light tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-[12px] font-light text-faint">{hint}</p>}
    </div>
  );
}

async function Content() {
  await requireAdminPage();
  const [s, log] = await Promise.all([systemStatus(), recentAudit()]);
  return (
    <>
      <PageHero icon={<Activity strokeWidth={1.5} />} eyebrow="النظام" title="صحة النظام" subtitle="قاعدة البيانات، الذكاء، الإعدادات الناقصة، وسجلّ كل شي عملته من هون." chips={[{ text: `قاعدة البيانات ${s.dbLatencyMs}ms`, tone: s.dbLatencyMs < 200 ? "accent" : "danger" }, { text: `شغّال من ${s.uptimeMin} دقيقة` }, { text: `Node ${s.node}` }]} />

      <section aria-label="آخر ساعة" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="طلبات للذكاء (ساعة)" value={n0(s.lastHour.requests)} />
        <Stat label="متوسط الاستجابة" value={`${n0(s.lastHour.avgLatencyMs)}ms`} />
        <Stat label="توكنات (ساعة)" value={n0(s.lastHour.tokens)} />
        <Stat label="إعادة محاولات (ساعة)" value={n0(s.lastHour.retries)} hint="كثرتها = الذكاء بيغلط أو بيتأخر" />
      </section>

      <section aria-label="الأرقام" className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="مستخدمين" value={n0(s.counts.users)} />
        <Stat label="محادثات" value={n0(s.counts.conversations)} />
        <Stat label="رسائل" value={n0(s.counts.messages)} />
        <Stat label="ذكريات" value={n0(s.counts.memories)} />
        <Stat label="مهام" value={n0(s.counts.tasks)} />
      </section>

      <section className="mt-8" aria-label="الإعدادات">
        <h2 className="mb-4 text-xl font-light">الإعداد (.env)</h2>
        <ul className="nova-panel divide-y divide-line">
          {s.config.map((c) => (
            <li key={c.name} className="flex items-center justify-between px-5 py-3 text-[13.5px] font-light">
              <span dir="ltr">{c.name}</span>
              <span className={c.ok ? "text-accent" : "text-danger"}>{c.ok ? "موجود" : "ناقص"}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[12.5px] font-light text-faint">بنعرض بس إذا القيمة موجودة، ما بنعرض المفاتيح أبداً.</p>
      </section>

      <section className="mt-8" aria-label="السجل">
        <h2 className="mb-4 text-xl font-light">سجلّ العمليات</h2>
        {log.length === 0 ? (
          <p className="nova-panel px-6 py-8 text-center text-[14px] font-light text-muted">لسا ما عملت شي من اللوحة.</p>
        ) : (
          <ul className="nova-panel divide-y divide-line">
            {log.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[13.5px] font-light">
                <span className="min-w-0">
                  <span>{ACTIONS[l.action] ?? l.action}</span>
                  {l.target && <span dir="ltr" className="ms-2 text-muted">{l.target}</span>}
                  {l.detail && <span className="ms-2 text-faint">{l.detail}</span>}
                </span>
                <span className="shrink-0 text-[12px] text-faint">
                  {l.actor} · {when(l.at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="mt-6 text-[12.5px] font-light text-faint">
        <Link href="/admin/settings" className="underline underline-offset-4 hover:text-foreground">وضع الصيانة والإعلان</Link> من الإعدادات.
      </p>
    </>
  );
}
