import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Check, Globe, ImageIcon, MessageCircle, Minus, Sparkles, Zap, BrainCircuit, ShieldCheck, Infinity as InfinityIcon, Hourglass } from "lucide-react";
import { SiteHeader } from "@/components/site/site-header";
import { PayButton } from "@/components/billing/pay-button";
import { getSettings } from "@/server/admin/settings";
import { CATALOG, PHOTO_CREDITS, PLANS } from "@/server/billing/plans";
import { getT } from "@/lib/i18n/server";
import { OplexCredit } from "@/components/brand/oplex";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("الباقات") };
}

const usd = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

export default function PricingPage() {
  return (<Suspense fallback={<div className="min-h-screen" />}><PricingContent /></Suspense>);
}

async function PricingContent() {
  await connection(); // the limits come from the database (they can change while the app runs) and the language from the visitor
  const t = await getT();
  const s = await getSettings();
  const PRO = PLANS.PRO;
  const freeCredits = s.freeDailyCredits;
  const proCredits = s.proDailyCredits;
  const times = Math.max(1, Math.round(proCredits / Math.max(1, freeCredits)));

  const features: { text: string; free: boolean | string; pro: boolean | string }[] = [
    { text: t("محادثة بدون حدّ للمواضيع"), free: true, pro: true },
    { text: t("رصيد كل 4 ساعات"), free: t("{n} رصيد", { n: freeCredits }), pro: t("{n} رصيد", { n: proCredits }) },
    { text: t("المواعيد والمهام والتذكيرات والأهداف"), free: true, pro: true },
    { text: t("الذاكرة والمحادثات المحفوظة"), free: true, pro: true },
    { text: t("صور بالرسالة الواحدة"), free: t("حتى {n}", { n: s.freeMaxPhotos }), pro: t("حتى {n}", { n: s.proMaxPhotos }) },
    { text: t("Oplex Pro (تفكير أعمق)"), free: false, pro: true },
    { text: t("تتبّع الخطوات والحركة"), free: false, pro: true },
    { text: t("الرد بوقت الذروة"), free: t("عادي"), pro: t("أولوية") },
  ];

  const costs = [
    { icon: MessageCircle, what: t("رسالة عادية"), credits: "1" },
    { icon: BrainCircuit, what: t("مسألة أو شرح مطوّل أو سؤال عميق"), credits: "2" },
    { icon: Globe, what: t("بحث عالنت (أسعار، أخبار)"), credits: "+1" },
    { icon: ImageIcon, what: t("كل صورة بتنقرأ"), credits: String(PHOTO_CREDITS) },
  ];

  const faq = [
    { q: t("شو يعني «رصيد»؟"), a: t("تقريباً رسالة وحدة. الرسائل الخفيفة بتاخد رصيد، والصور والمسائل الطويلة بتاخد أكتر لأنها بتكلّف أكتر. الرصيد بيرجع كل 4 ساعات لحاله.") },
    { q: t("شو اللي بيصير لما يخلص رصيدي؟"), a: t("بتستنى كم ساعة (بيرجع الرصيد كل 4 ساعات)، أو بتشتري حزمة رصيد بتكمّل فيها فوراً، أو بتفعّل Pro. ما في شي بينحذف.") },
    { q: t("هل رصيد الحزم بينتهي؟"), a: t("لا. حزم الرصيد ما بتنتهي ولا بتتصفّر، وبتنصرف بعد رصيدك العادي.") },
    { q: t("كيف بدفع؟"), a: t("بتدفع من صفحة الدفع الخاصة فينا، وبعدين بتكتب رقم الفاتورة وبتحط صورتها هون. بنراجعها وبنفعّل حسابك، عادةً خلال ساعات.") },
    { q: t("بقدر ألغي Pro؟"), a: t("Pro لشهر واحد بدون تجديد تلقائي: ما في شي بيسحب منك. بتجدّد لما بدك.") },
  ];

  const Cell = ({ v }: { v: boolean | string }) =>
    typeof v === "string" ? <span className="text-[13.5px] text-foreground">{v}</span> : v ? <Check className="size-[17px] text-accent" strokeWidth={2} aria-label={t("نعم")} /> : <Minus className="size-[17px] text-faint" strokeWidth={1.6} aria-label={t("لا")} />;

  const bullet = (text: string, accent = false) => (
    <li className="flex items-center gap-3">
      <span className={`grid size-[22px] shrink-0 place-items-center rounded-full ${accent ? "bg-accent/20 text-accent" : "bg-foreground/[0.07] text-muted"}`}>
        <Check className="size-[13px]" strokeWidth={2.4} aria-hidden />
      </span>
      {text}
    </li>
  );

  const packs = (["PACK_S", "PACK_L"] as const).map((k) => ({ k, ...CATALOG[k], credits: k === "PACK_S" ? CATALOG.PACK_S.credits : CATALOG.PACK_L.credits }));
  const bestPack = packs.reduce((best, p) => (p.amountUsd / p.credits < best.amountUsd / best.credits ? p : best));

  return (
    <div className="nova-ambient min-h-dvh">
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl px-5 pb-28 pt-14 md:px-8 md:pt-20">
        <header className="nova-glow nova-stagger relative text-center">
          <p className="eyebrow mb-5">{t("الباقات")}</p>
          <h1 className="text-4xl font-light leading-[1.15] tracking-tight md:text-6xl">
            {t("ابدأ مجاناً.")} <span className="bg-gradient-to-l from-accent to-foreground/70 bg-clip-text text-transparent">{t("ادفع لما تحتاج أكتر.")}</span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-[16px] font-light leading-relaxed text-muted">{t("بدون التزام وبدون تجديد تلقائي. كل شي بنفس الجودة، والفرق بس بكم رسالة وصورة بتبعت كل 4 ساعات.")}</p>
          <ul className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[13px] font-light text-muted">
            <li className="flex items-center gap-2"><ShieldCheck className="size-[15px] text-accent" strokeWidth={1.6} aria-hidden /> {t("بدون بطاقة للبدء")}</li>
            <li className="flex items-center gap-2"><Hourglass className="size-[15px] text-accent" strokeWidth={1.6} aria-hidden /> {t("بدون تجديد تلقائي")}</li>
            <li className="flex items-center gap-2"><InfinityIcon className="size-[15px] text-accent" strokeWidth={1.6} aria-hidden /> {t("رصيد الحزم ما بينتهي")}</li>
          </ul>
        </header>

        <section className="mt-14 grid items-stretch gap-5 md:grid-cols-2" aria-label={t("الباقات")}>
          <article className="nova-panel nova-lift nova-rise flex flex-col p-7 md:p-9">
            <p className="text-[13px] font-medium tracking-wide text-muted">{t("مجاني")}</p>
            <p className="mt-4 flex items-baseline gap-2">
              <span className="text-6xl font-extralight tabular-nums">$0</span>
              <span className="text-sm font-light text-faint">{t("للأبد")}</span>
            </p>
            <p className="mt-3 text-[14.5px] font-light leading-relaxed text-muted">{t("كل المميزات الأساسية، بحدّ كل 4 ساعات مريح للاستعمال العادي.")}</p>
            <div className="mt-6">
              <div className="flex items-baseline justify-between text-[12.5px] font-light text-faint">
                <span>{t("رصيد هالفترة")}</span>
                <span className="tabular-nums text-muted">{freeCredits}</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]" aria-hidden>
                <div className="nova-bar-fill h-full rounded-full bg-foreground/35" style={{ width: `${Math.max(6, Math.round((freeCredits / Math.max(freeCredits, proCredits)) * 100))}%` }} />
              </div>
            </div>
            <ul className="mt-7 flex flex-col gap-3.5 text-[14.5px] font-light">
              {bullet(t("{n} رصيد كل 4 ساعات", { n: freeCredits }))}
              {bullet(t("حتى {n} صور بالرسالة", { n: s.freeMaxPhotos }))}
              {bullet(t("مواعيد ومهام وتذكيرات وذاكرة"))}
            </ul>
            <div className="mt-auto pt-9">
              <Link href="/sign-up" className="nova-cta-ghost w-full px-7 py-3.5">
                {t("ابدأ مجاناً")}
              </Link>
            </div>
          </article>

          <div className="nova-lock nova-rise rounded-[1.75rem] p-px" style={{ animationDelay: "90ms" }}>
            <article className="nova-lift relative flex h-full flex-col overflow-hidden rounded-[calc(1.75rem-1px)] bg-background p-7 shadow-[0_30px_90px_rgb(91_124_255/0.12)] md:p-9">
              <div aria-hidden className="pointer-events-none absolute -top-24 start-1/2 h-52 w-96 -translate-x-1/2 rounded-full bg-accent/25 blur-3xl" />
              <div className="relative flex items-center justify-between">
                <p className="flex items-center gap-2 text-[13px] font-medium tracking-wide text-accent">
                  <Zap className="size-[14px]" strokeWidth={2} aria-hidden /> {PRO.name}
                </p>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-3 py-1 text-[11.5px] text-accent">
                  <Sparkles className="size-3" aria-hidden /> {t("الأشهر")}
                </span>
              </div>
              <p className="relative mt-4 flex items-baseline gap-2">
                <span className="text-6xl font-extralight tabular-nums">{usd(PRO.priceUsd)}</span>
                <span className="text-sm font-light text-faint">{t("/ شهر")}</span>
              </p>
              <p className="relative mt-3 text-[14.5px] font-light leading-relaxed text-muted">{t("لمين بيستعمل Oplex كل يوم: رصيد كبير، صور أكتر، وتتبّع الحركة.")}</p>
              <div className="relative mt-6">
                <div className="flex items-baseline justify-between text-[12.5px] font-light text-faint">
                  <span>{t("رصيد هالفترة")}</span>
                  <span className="tabular-nums text-accent">{proCredits}</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]" aria-hidden>
                  <div className="nova-bar-fill h-full w-full rounded-full bg-gradient-to-l from-accent to-accent/50" />
                </div>
              </div>
              <ul className="relative mt-7 flex flex-col gap-3.5 text-[14.5px] font-light">
                {bullet(t("{n} رصيد كل 4 ساعات ({x}× المجاني)", { n: proCredits, x: times }), true)}
                {bullet(t("حتى {n} صورة بالرسالة", { n: s.proMaxPhotos }), true)}
                {bullet(t("تتبّع الخطوات والحركة بالخلفية"), true)}
                {bullet(t("أولوية بالردود"), true)}
              </ul>
              <div className="relative mt-auto pt-9">
                <PayButton kind="PRO_MONTH" label={t("اشتراك Pro — شهر")} className="nova-cta w-full px-7 py-3.5">
                  {t("فعّل Pro")}
                </PayButton>
              </div>
            </article>
          </div>
        </section>

        <section className="mt-24" aria-labelledby="how">
          <h2 id="how" className="text-2xl font-light">{t("كيف بنحسب الرصيد")}</h2>
          <p className="mt-2 text-[14.5px] font-light text-muted">{t("الرصيد تقريباً رسالة. اللي بيكلّف أكتر بياخد أكتر.")}</p>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {costs.map((c, i) => (
              <li key={c.what} className="nova-panel nova-lift nova-rise flex flex-col gap-5 p-5" style={{ animationDelay: `${i * 70}ms` }}>
                <div className="flex items-center justify-between">
                  <span className="nova-badge" aria-hidden>
                    <c.icon strokeWidth={1.5} />
                  </span>
                  <span className="text-3xl font-extralight tabular-nums text-accent">{c.credits}</span>
                </div>
                <span className="text-[14px] font-light leading-snug text-muted">{c.what}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-24" aria-labelledby="packs">
          <h2 id="packs" className="text-2xl font-light">{t("خلص رصيدك؟ اشتري حزمة.")}</h2>
          <p className="mt-2 text-[14.5px] font-light text-muted">{t("رصيد إضافي ما بيتصفّر ولا بينتهي، بينصرف بعد رصيدك العادي.")}</p>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {packs.map((p) => (
              <div key={p.k} className={`nova-panel nova-lift relative flex items-center justify-between gap-4 p-6 ${p.k === bestPack.k ? "border-accent/30" : ""}`}>
                {p.k === bestPack.k && <span className="absolute -top-2.5 start-6 rounded-full bg-accent px-3 py-0.5 text-[11px] font-medium text-background">{t("الأوفر")}</span>}
                <div>
                  <p className="text-xl font-light tabular-nums">{t("{n} رصيد", { n: p.credits })}</p>
                  <p className="mt-1 text-[13px] font-light text-faint">{t("{price} · {cents} سنت للرصيد", { price: usd(p.amountUsd), cents: ((p.amountUsd / p.credits) * 100).toFixed(1) })}</p>
                </div>
                <PayButton kind={p.k} label={t("حزمة {n} رصيد", { n: p.credits })} className="nova-cta-ghost shrink-0 px-6 py-2.5 text-[13.5px]">
                  {t("اشتري {price}", { price: usd(p.amountUsd) })}
                </PayButton>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-24" aria-labelledby="compare">
          <h2 id="compare" className="text-2xl font-light">{t("المقارنة")}</h2>
          <div className="nova-panel mt-6 overflow-hidden">
            <div className="grid grid-cols-[1fr_6.5rem_6.5rem] gap-x-4 border-b border-line px-5 py-3 text-[12.5px] font-light text-faint md:px-7">
              <span />
              <span className="text-center">{t("مجاني")}</span>
              <span className="text-center text-accent">{PRO.name}</span>
            </div>
            {features.map((f) => (
              <div key={f.text} className="nova-row grid grid-cols-[1fr_6.5rem_6.5rem] items-center gap-x-4 border-b border-line px-5 py-3.5 last:border-0 md:px-7">
                <span className="text-[14.5px] font-light">{f.text}</span>
                <span className="flex justify-center"><Cell v={f.free} /></span>
                <span className="flex justify-center"><Cell v={f.pro} /></span>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-24" aria-labelledby="faq">
          <h2 id="faq" className="text-2xl font-light">{t("أسئلة شائعة")}</h2>
          <div className="mt-6 grid gap-3">
            {faq.map((f) => (
              <details key={f.q} className="nova-panel nova-faq group px-5 md:px-7">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 text-[15.5px]">
                  {f.q}
                  <span aria-hidden className="text-faint transition-transform duration-300 group-open:rotate-45">+</span>
                </summary>
                <p className="nova-fade -mt-1 pb-5 text-[14.5px] font-light leading-relaxed text-muted">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="nova-panel nova-glow relative mt-24 overflow-hidden px-6 py-12 text-center md:py-16">
          <h2 className="text-3xl font-light tracking-tight md:text-4xl">{t("جرّب Oplex هلق.")}</h2>
          <p className="mx-auto mt-3 max-w-md text-[15px] font-light text-muted">{t("ابدأ بالباقة المجانية، وارفع لما تحس إنك محتاج أكتر.")}</p>
          <Link href="/sign-up" className="nova-cta mt-8 inline-flex px-9 py-3.5">
            {t("ابدأ مجاناً")}
          </Link>
        </section>
        <p className="mt-14 text-center">
          <OplexCredit />
        </p>
      </main>
    </div>
  );
}
