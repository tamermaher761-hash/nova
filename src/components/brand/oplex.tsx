"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n/client";

/** The Oplex logo (the maker of Oplex). */
export function OplexLogo({ size = 20, className = "" }: { size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/brand/oplex-160.png" alt="" aria-hidden width={size} height={size} className={className} style={{ width: size, height: size }} />
  );
}

/** «من [logo] Oplex» — a small credit line that links to the About page. */
export function OplexCredit({ className = "" }: { className?: string }) {
  const t = useT();
  return (
    <Link href="/about" aria-label={t("عن Oplex")} className={`group inline-flex min-h-11 items-center gap-2 text-[12.5px] font-light text-faint transition-colors hover:text-foreground ${className}`}>
      <span>{t("بواسطة")}</span>
      <OplexLogo size={18} className="transition-transform duration-500 group-hover:rotate-[20deg] group-hover:scale-110" />
      <span className="tracking-[0.12em]">Oplex</span>
    </Link>
  );
}
