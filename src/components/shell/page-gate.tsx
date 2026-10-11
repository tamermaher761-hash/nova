"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Wrench } from "lucide-react";
import { useSiteNotice } from "./site-notice";
import { pageKeyOf } from "@/lib/maintenance-pages";
import { useT } from "@/lib/i18n/client";

/**
 * A page the owner put under maintenance shows this instead of itself (the rest of the app keeps working). An admin still sees the
 * page, with a line saying it is closed for everyone else. It follows the owner's switch within a minute, without a reload.
 */
export function PageGate({ children }: { children: ReactNode }) {
  const t = useT();
  const pathname = usePathname();
  const site = useSiteNotice();
  const key = pageKeyOf(pathname);
  const down = Boolean(key && site?.pages?.keys.includes(key));
  if (!down || !site?.pages) return children;

  if (site.pages.bypass)
    return (
      <>
        <div role="status" className="flex items-center justify-center gap-2 border-b border-accent/20 bg-accent/[0.07] px-5 py-2 text-center text-[13px] font-light">
          <Wrench className="size-[14px] shrink-0 text-accent" aria-hidden />
          {t("هالصفحة بالصيانة للناس. إنت كأدمن بتقدر تكمّل عادي.")}
        </div>
        {children}
      </>
    );

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-5 px-6 py-24 text-center">
      <span className="grid size-16 place-items-center rounded-2xl border border-line text-accent" aria-hidden>
        <Wrench className="size-7" strokeWidth={1.4} />
      </span>
      <h1 className="text-2xl font-light">{t("هالصفحة بالصيانة")}</h1>
      <p className="text-[15px] font-light leading-relaxed text-muted">{site.pages.message}</p>
      <Link href="/chat" className="mt-2 rounded-full border border-line-strong px-6 py-2.5 text-sm transition-colors hover:border-accent hover:text-accent">
        {t("ارجع لـ Oplex")}
      </Link>
    </main>
  );
}
