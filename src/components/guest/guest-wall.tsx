"use client";

import Link from "next/link";
import { ArrowLeft, Sparkles } from "lucide-react";
import { useT } from "@/lib/i18n/client";

const LINES = 7;

/**
 * The end of the free messages. Thin violet lines streak in from the right edge, the outline of the card is drawn after them
 * (starting where the lines came from), the card fills with light, and only then does what it says rise into place.
 */
export function GuestWall() {
  const t = useT();
  return (
    <div className="nova-wall relative mt-12 p-7 text-center md:p-10" role="region" aria-label={t("انتهت الرسائل المجانية")}>
      <div aria-hidden className="nova-wall-bg" />
      <svg aria-hidden className="nova-wall-border" width="100%" height="100%">
        <defs>
          <linearGradient id="nova-wall-grad" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d4ccff" />
            <stop offset="50%" stopColor="#a597ff" />
            <stop offset="100%" stopColor="#6f5ff0" />
          </linearGradient>
        </defs>
        <rect pathLength={1} rx="24" ry="24" fill="none" stroke="url(#nova-wall-grad)" strokeWidth="1.5" />
      </svg>
      <div aria-hidden className="nova-wall-lines">
        {Array.from({ length: LINES }, (_, i) => (
          <span key={i} style={{ ["--k" as string]: i }} />
        ))}
      </div>

      <div className="nova-wall-body relative">
        <span className="nova-badge nova-badge-lg mx-auto" aria-hidden>
          <Sparkles strokeWidth={1.4} />
        </span>
        <p className="mt-6 text-2xl font-light md:text-[1.7rem]">{t("حلو الحكي معك. كمّل بحساب مجاني.")}</p>
        <p className="mx-auto mt-3 max-w-sm text-[14.5px] font-light leading-relaxed text-muted">{t("خلّصت رسائلك المجانية. بالحساب بتكمّل بدون حدّ، وبتحفظ محادثاتك، وبتفتح المواعيد والمهام والتذكيرات والذاكرة.")}</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link href="/sign-up" className="nova-cta px-8 py-3.5">
            {t("إنشاء حساب مجاني")}
            <ArrowLeft className="nova-cta-arrow size-[16px]" strokeWidth={2} aria-hidden />
          </Link>
          <Link href="/sign-in" className="nova-cta-ghost px-7 py-3.5">
            {t("عندي حساب")}
          </Link>
        </div>
      </div>
    </div>
  );
}
