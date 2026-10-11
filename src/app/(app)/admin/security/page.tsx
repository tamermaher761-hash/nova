import type { Metadata } from "next";
import { Suspense } from "react";
import { ShieldCheck } from "lucide-react";
import { requireAdminPage } from "@/server/admin/guard";
import { securityOverview } from "@/server/admin/security";
import { PageHero } from "@/components/shell/page-kit";
import { BlockIpForm, UnblockButton } from "@/components/admin/ip-controls";
import { ago, n0 } from "@/components/admin/format";

export const metadata: Metadata = { title: "الحماية · الإدارة" };

export default function SecurityPage() {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-3xl bg-surface/60" />}>
      <Content />
    </Suspense>
  );
}

const KINDS: Record<string, string> = {
  rate_limited: "تجاوز حدّ الطلبات",
  blocked: "عنوان محظور حاول",
  auto_ban: "حظر تلقائي",
  bad_origin: "طلب من موقع غريب",
  login_failed: "تسجيل دخول فاشل",
  login_locked: "حساب انقفل مؤقتاً",
  signup_flood: "إنشاء حسابات بكثرة",
  bad_link: "رابط خطير",
  link_blocked: "محاولة فتح عنوان داخلي",
  upload_rejected: "ملف مرفوض",
};
const SERIOUS = new Set(["auto_ban", "link_blocked", "bad_link", "login_locked", "signup_flood"]);

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="nova-item nova-panel p-5">
      <p className="eyebrow">{label}</p>
      <p className="mt-2.5 text-2xl font-light tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-[12px] font-light text-faint">{hint}</p>}
    </div>
  );
}

const LAYERS = [
  ["هيدرز الأمان", "سياسة محتوى صارمة (ما بيحمّل شي من برا)، ومنع التأطير، وHTTPS إجباري."],
  ["حدّ المحاولات بالقاعدة", "تسجيل الدخول، التسجيل، الشات، الرفع والدفع. محسوبة بالقاعدة فبتصمد على Vercel."],
  ["قفل الحساب", "8 كلمات سر غلط على نفس الحساب = قفل 15 دقيقة، من أي مكان."],
  ["حظر العناوين", "يدوي من هون، وتلقائي ساعة لما عنوان يكثّر المحاولات."],
  ["فحص الأصل (CSRF)", "أي طلب POST من موقع تاني بيترفض."],
  ["فتح الروابط بأمان", "ما بيفتح عناوين داخلية أبداً، بيتحقق من كل تحويلة، وبيتجاهل أي أوامر مخبّاة داخل الصفحة."],
];

async function Content() {
  await requireAdminPage();
  const s = await securityOverview();
  const active = s.blocked.filter((b) => b.active);
  return (
    <>
      <PageHero icon={<ShieldCheck strokeWidth={1.5} />} eyebrow="الحماية" title="الحماية والأمان" subtitle="كل شي وقّفته الحماية بآخر 24 ساعة، والعناوين المحظورة، وتحكم يدوي." chips={[{ text: `${n0(active.length)} عنوان محظور`, tone: active.length ? "danger" : "accent" }, { text: `${n0(s.day.total)} حدث اليوم` }]} />

      <section aria-label="آخر 24 ساعة" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="محاولات دخول فاشلة" value={n0(s.day.failedLogins)} hint="كلمة سر غلط أو حساب مقفول" />
        <Stat label="طلبات انقطعت" value={n0(s.day.limited)} hint="تجاوز الحدّ أو عنوان محظور" />
        <Stat label="روابط خطيرة" value={n0(s.day.badLinks)} hint="اللي طلب أحدهم يفحصها" />
        <Stat label="حظر تلقائي" value={n0(s.day.autoBans)} hint="عناوين كثّرت المحاولات" />
      </section>

      <section className="mt-10" aria-label="العناوين المحظورة">
        <h2 className="mb-1 text-xl font-light">العناوين المحظورة</h2>
        <p className="mb-5 text-[13.5px] font-light text-muted">المحظور ما بيقدر يسجّل دخول، ولا يرسل شات أو يرفع صور. جهازك المحلي ما بينحظر أبداً.</p>
        <div className="nova-panel p-5">
          <BlockIpForm />
        </div>
        {s.blocked.length > 0 && (
          <ul className="nova-panel mt-4 divide-y divide-line">
            {s.blocked.map((b) => (
              <li key={b.ip} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-[13.5px] font-light">
                <span className="min-w-0">
                  <span dir="ltr">{b.ip}</span>
                  <span className="ms-3 text-faint">
                    {b.auto ? "تلقائي" : "يدوي"}
                    {b.reason ? ` · ${b.reason}` : ""}
                    {" · "}
                    {!b.active ? "انتهى" : b.until ? `لحد ${new Date(b.until).toLocaleString("ar-u-nu-latn", { dateStyle: "short", timeStyle: "short" })}` : "دائم"}
                  </span>
                </span>
                <UnblockButton ip={b.ip} />
              </li>
            ))}
          </ul>
        )}
        {s.topIps.length > 0 && (
          <p className="mt-4 text-[12.5px] font-light text-faint">
            الأكثر إزعاجاً اليوم:{" "}
            {s.topIps.map((t, i) => (
              <span key={t.ip}>
                {i ? " · " : ""}
                <span dir="ltr">{t.ip}</span> ({n0(t.n)})
              </span>
            ))}
          </p>
        )}
      </section>

      <section className="mt-10" aria-label="آخر الأحداث">
        <h2 className="mb-4 text-xl font-light">آخر الأحداث</h2>
        {s.events.length === 0 ? (
          <p className="nova-panel px-6 py-8 text-center text-[14px] font-light text-muted">ولا شي لسا. الحماية شغّالة وهادية.</p>
        ) : (
          <ul className="nova-panel divide-y divide-line">
            {s.events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[13.5px] font-light">
                <span className="min-w-0">
                  <span className={SERIOUS.has(e.kind) ? "text-danger" : ""}>{KINDS[e.kind] ?? e.kind}</span>
                  {e.ip && <span dir="ltr" className="ms-2 text-muted">{e.ip}</span>}
                  {e.detail && <span dir="ltr" className="ms-2 break-all text-faint">{e.detail}</span>}
                </span>
                <span className="shrink-0 text-[12px] text-faint">{ago(e.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-10" aria-label="طبقات الحماية">
        <h2 className="mb-4 text-xl font-light">شو بيحميك</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {LAYERS.map(([t, d]) => (
            <li key={t} className="nova-panel p-5">
              <p className="text-[14.5px]">{t}</p>
              <p className="mt-1.5 text-[13px] font-light leading-relaxed text-muted">{d}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
