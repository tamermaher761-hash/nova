"use client";

import Link from "next/link";
import { Zap } from "lucide-react";
import { useBilling } from "./billing-client";
import { useT } from "@/lib/i18n/client";

/** The foot of the sidebar: how much of today is left, as a thin bar — and the way up when it runs low. */
export function SidebarCredits() {
  const t = useT();
  const b = useBilling();
  if (!b) return <div className="h-[4.5rem] rounded-xl bg-foreground/[0.03]" aria-hidden />;
  const s = b.status;
  const left = Math.max(0, Math.min(100, Math.round((s.dailyLeft / Math.max(1, s.dailyLimit)) * 100)));
  const low = s.totalLeft <= Math.max(3, Math.round(s.dailyLimit * 0.15));
  return (
    <Link href="/pricing" className="nova-lift group block rounded-xl border border-line bg-foreground/[0.02] px-3.5 py-3 transition-colors hover:border-accent/40">
      <div className="flex items-center justify-between text-[12px] font-light">
        <span className="flex items-center gap-1.5 text-muted">
          <Zap className="size-[13px] text-accent" strokeWidth={1.8} aria-hidden />
          <span key={s.totalLeft} className="nova-tick tabular-nums text-foreground">{s.totalLeft}</span> {t("رصيد")}
        </span>
        {s.plan === "PRO" ? <span className="rounded bg-accent/20 px-1.5 text-[9.5px] font-medium tracking-wide text-accent">PRO</span> : <span className="text-faint transition-colors group-hover:text-accent">{t("ترقية")}</span>}
      </div>
      <div className="mt-2.5 h-[3px] overflow-hidden rounded-full bg-foreground/[0.08]" aria-hidden>
        <div key={left} className={`nova-bar-fill h-full rounded-full ${low ? "bg-danger/80" : "bg-gradient-to-l from-accent to-accent/50"}`} style={{ width: `${left}%` }} />
      </div>
    </Link>
  );
}
