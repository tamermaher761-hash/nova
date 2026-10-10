import Link from "next/link";
import type { Metadata } from "next";
import { SiteHeader } from "@/components/site/site-header";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("ما لقينا الصفحة") };
}

/** 404: a quiet dead end with a way out — the orb has wandered off. */
export default async function NotFound() {
  const t = await getT();
  return (
    <div className="nova-ambient flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-6 py-16 text-center">
        <span aria-hidden className="pointer-events-none absolute select-none text-[min(46vw,26rem)] font-extralight leading-none tracking-tighter text-foreground/[0.035]">
          404
        </span>
        <div className="nova-stagger relative flex flex-col items-center">
          <span className="nova-hero mb-12" aria-hidden>
            <span className="nova-mark nova-float size-9" />
          </span>
          <p className="text-[12px] font-medium tracking-[0.38em] text-accent/80">404</p>
          <h1 className="mt-4 text-4xl font-light tracking-tight md:text-6xl">{t("ضيّعنا الصفحة.")}</h1>
          <p className="mt-5 max-w-md text-[16px] font-light leading-relaxed text-muted">{t("الرابط غلط، أو الصفحة انحذفت، أو لسا ما انعملت. مش مشكلة، منرجعك لمكان معروف.")}</p>
          <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
            <Link href="/" className="nova-cta px-8 py-3.5">
              {t("ارجع للرئيسية")}
            </Link>
            <Link href="/chat" className="nova-cta-ghost px-7 py-3.5">
              {t("افتح المحادثات")}
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
