"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { LanguageSwitch } from "@/components/shell/language-switch";
import { OplexCredit } from "@/components/brand/oplex";

/**
 * The header for everything outside the app (the guest chat, sign in / sign up, a missing page): the wordmark on one side, and on the
 * other either «sign in / create account» or — if you are already signed in — a way back into the app. A glass bar that sits on the
 * page without boxing it in.
 */
export function SiteHeader({ highlight }: { highlight?: "sign-in" | "sign-up" }) {
  const t = useT();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void fetch("/api/me", { cache: "no-store" })
      .then((r) => alive && setSignedIn(r.ok))
      .catch(() => alive && setSignedIn(false));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <header className="sticky top-0 z-40 border-b border-line/60 bg-background/65 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-5 md:px-8">
        <Link href="/" className="group flex min-h-11 items-center gap-3 text-[14px] font-medium tracking-[0.2em] sm:tracking-[0.38em]" aria-label={t("Oplex — الصفحة الرئيسية")}>
          <span className="nova-mark size-2.5 transition-transform duration-500 group-hover:scale-125" aria-hidden />
          Oplex
        </Link>
        <nav className="flex items-center gap-1.5 sm:gap-2" aria-label={t("الحساب")}>
          <span className="me-2 hidden lg:block">
            <OplexCredit />
          </span>
          <LanguageSwitch />
          <Link href="/pricing" className="hidden rounded-full px-4 py-2 text-[13.5px] font-light text-muted transition-colors hover:text-foreground sm:block">
            {t("الباقات")}
          </Link>
          {signedIn ? (
            <Link href="/chat" className="nova-cta px-4 py-2 text-[13px] sm:px-5 sm:text-[13.5px]">
              {t("افتح Oplex")}
            </Link>
          ) : (
            <>
              <Link
                href="/sign-in"
                aria-current={highlight === "sign-in" ? "page" : undefined}
                className="nova-cta-ghost px-3.5 py-2 text-[13px] sm:px-5 sm:text-[13.5px] aria-[current=page]:text-foreground"
              >
                {t("تسجيل الدخول")}
              </Link>
              <Link
                href="/sign-up"
                aria-current={highlight === "sign-up" ? "page" : undefined}
                className="nova-cta px-3.5 py-2 text-[13px] sm:px-5 sm:text-[13.5px]"
              >
                {t("إنشاء حساب")}
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
