"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useLocale, persistLocale } from "@/lib/i18n/client";
import type { Locale } from "@/lib/i18n/locales";

/** «EN | ع» — flips the whole site between English and Arabic. */
export function LanguageSwitch({ className = "" }: { className?: string }) {
  const router = useRouter();
  const locale = useLocale();
  const [pending, start] = useTransition();
  const next: Locale = locale === "ar" ? "en" : "ar";
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        persistLocale(next);
        start(() => router.refresh());
      }}
      lang={next}
      title={next === "en" ? "English" : "العربية"}
      aria-label={next === "en" ? "Switch to English" : "التبديل إلى العربية"}
      className={`grid h-10 min-w-10 place-items-center md:h-8 md:min-w-8 rounded-full border border-line px-2.5 text-[12px] font-medium tracking-wide text-muted transition-colors hover:border-line-strong hover:text-foreground disabled:opacity-60 ${className}`}
    >
      {next === "en" ? "EN" : "عربي"}
    </button>
  );
}
