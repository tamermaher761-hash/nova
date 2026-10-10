"use client";

import { useLocale } from "@/lib/i18n/client";

/** The «go» arrow: points left in Arabic (right-to-left) and right in English, and nudges that way on hover (inside a `group`). */
export function Arrow({ className = "" }: { className?: string }) {
  const locale = useLocale();
  return (
    <span aria-hidden className={`${className} transition-transform duration-300 rtl:group-hover:-translate-x-1 ltr:group-hover:translate-x-1`}>
      {locale === "ar" ? "←" : "→"}
    </span>
  );
}
