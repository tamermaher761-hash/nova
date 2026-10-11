import type { Metadata } from "next";
import { Suspense } from "react";
import { LifeBuoy } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { listThreads } from "@/server/support/service";
import { PageHero } from "@/components/shell/page-kit";
import { SupportDesk } from "@/components/support/support-desk";
import { getLocale, getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("الدعم") };
}

const FAQ: [string, string][] = [
  ["كيف بيشتغل الرصيد؟", "كل رسالة بتاخد رصيد: العادية 1، والمسألة أو الشرح العميق 2، والبحث عالنت +1. الصورة 3، ولقطات الفيديو أرخص (2 + 1 لكل لقطة). الرصيد المجاني بيتجدّد كل 4 ساعات، ورصيد الباقات المشتراة ما بينتهي."],
  ["دفعت وما اشتغل Pro", "بعد الدفع ابعت رقم الفاتورة وصورتها من صفحة الباقات، وبنراجعها ونفعّل Pro. إذا مرّ وقت وما انفعّل، اكتبلنا تحت مع رقم الفاتورة."],
  ["ليش ما بقدر أرسل رسالة؟", "غالباً خلص رصيدك حالياً، أو التطبيق بالصيانة. بتشوف سبب واضح فوق صندوق الكتابة. إذا ما في سبب ظاهر اكتبلنا."],
  ["كيف أبعت فيديو؟", "من زر الصور بصندوق الكتابة اختر فيديو. Oplex بتاخد منه لقطات وبتسمع الكلام اللي فيه إذا كان الصوت واضح. فيديو واحد بكل رسالة."],
  ["بيعرفوا شو بكتب؟", "محادثاتك مرتبطة بحسابك بس. بتقدر تحذف أي محادثة، وتشوف وتمسح اللي بتتذكره Oplex عنك من صفحة الذاكرة."],
  ["Oplex فتحت رابط، هل هو آمن؟", "Oplex بتفحص عنوان الرابط وطريقة ردّ الموقع وبتنبّهك لو في علامات احتيال. «ما لقيت علامات خطر» مش ضمانة، فلا تدخل كلمات سر أو بطاقات إلا بمواقع بتعرفها."],
];

export default async function SupportPage({ searchParams }: PageProps<"/support">) {
  const t = await getT();
  return (
    <main className="mx-auto w-full max-w-3xl px-6 pb-24 pt-12 md:px-12 md:pt-20">
      <PageHero icon={<LifeBuoy strokeWidth={1.5} />} eyebrow={t("الدعم")} title={t("كيف بنساعدك؟")} subtitle={t("جوابك غالباً بالأسئلة الشائعة تحت. وإذا لا، اكتبلنا وبنرد عليك هون.")} />
      <section className="mb-12" aria-label={t("أسئلة شائعة")}>
        <h2 className="mb-4 text-xl font-light">{t("أسئلة شائعة")}</h2>
        <div className="nova-panel divide-y divide-line">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group px-5">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 text-[14.5px] [&::-webkit-details-marker]:hidden">
                {t(q)}
                <span aria-hidden className="text-faint transition-transform duration-200 group-open:rotate-45">+</span>
              </summary>
              <p className="-mt-1 pb-5 text-[13.5px] font-light leading-7 text-muted">{t(a)}</p>
            </details>
          ))}
        </div>
      </section>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-surface" />}>
        <Desk searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Desk({ searchParams }: { searchParams: PageProps<"/support">["searchParams"] }) {
  const user = await requireUser();
  const [threads, locale, sp] = await Promise.all([listThreads(user.id), getLocale(), searchParams]);
  const openId = typeof sp.t === "string" && threads.some((x) => x.id === sp.t) ? sp.t : undefined;
  return <SupportDesk threads={threads} openId={openId} locale={locale} />;
}
