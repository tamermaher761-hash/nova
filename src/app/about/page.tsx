import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SiteHeader } from "@/components/site/site-header";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("عن Oplex") };
}

const VALUES: [string, string][] = [
  ["هادئ", "واجهة بسيطة بدون ضجيج. الألوان والحركة بخدموك، مش بيشتتوك."],
  ["خصوصيتك أولاً", "محادثاتك مرتبطة بحسابك بس، وبتقدر تحذفها أو تمسح اللي بتتذكره Oplex عنك بأي وقت."],
  ["مفيد فعلاً", "مواعيد ومهام وتذكيرات وأهداف وصور وفيديو وروابط، من جملة وحدة بلهجتك."],
];

export default function AboutPage() {
  return (
    <div className="nova-ambient flex min-h-dvh flex-col">
      <Suspense fallback={<div className="h-16" />}>
        <SiteHeader />
      </Suspense>
      <Suspense fallback={<main className="flex-1" />}>
        <Content />
      </Suspense>
    </div>
  );
}

async function Content() {
  const t = await getT();
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 pb-24 pt-14 md:pt-24">
      <div className="nova-stagger flex flex-col items-center text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/oplex.png" alt="Oplex" width={132} height={132} className="size-[132px] drop-shadow-[0_0_44px_rgb(91_124_255/0.5)]" />
        <p className="eyebrow mt-8">Oplex</p>
        <h1 className="mt-3 text-4xl font-extralight tracking-tight md:text-5xl">{t("الشركة اللي بتبني Oplex")}</h1>
        <p className="mt-5 max-w-xl text-[15.5px] font-light leading-8 text-muted">{t("Oplex مساعد شخصي ذكي بيحكي بلهجتك، وبينظّم يومك، وبيتذكّر اللي بتحبه. بنيناه عشان يكون مساعد حقيقي مش مجرد شات.")}</p>
      </div>

      <ul className="mt-16 grid gap-4 sm:grid-cols-3">
        {VALUES.map(([title, text]) => (
          <li key={title} className="nova-panel p-6">
            <p className="text-[16px]">{t(title)}</p>
            <p className="mt-2.5 text-[13.5px] font-light leading-7 text-muted">{t(text)}</p>
          </li>
        ))}
      </ul>

      <div className="mt-14 flex flex-wrap items-center justify-center gap-3">
        <Link href="/support" className="nova-cta-ghost px-8 py-3 text-[14px]">
          {t("تواصل مع الدعم")}
        </Link>
        <Link href="/sign-up" className="nova-cta px-8 py-3 text-[14px]">
          {t("جرّب Oplex")}
        </Link>
      </div>
    </main>
  );
}
