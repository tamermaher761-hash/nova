"use client";

import Link from "next/link";
import { Zap } from "lucide-react";
import { useBilling } from "./billing-client";
import { useT } from "@/lib/i18n/client";

/** In the header: what is left to spend. It turns violet when it runs low, and a click goes to the plans. */
export function CreditsPill() {
  const t = useT();
  const b = useBilling();
  if (!b) return <span className="h-8 w-16" aria-hidden />;
  const s = b.status;
  const low = s.totalLeft <= Math.max(3, Math.round(s.dailyLimit * 0.15));
  return (
    <Link
      href="/pricing"
      title={t("{planName} · باقي {totalLeft} رصيد{v3}", { planName: s.planName, totalLeft: s.totalLeft, v3: s.packCredits ? ` (منها ${s.packCredits} مشتراة)` : "" })}
      aria-label={t("الرصيد المتبقي {totalLeft}", { totalLeft: s.totalLeft })}
      className={`flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-light tabular-nums transition-colors duration-300 ${low ? "nova-pill-low bg-accent/15 text-accent" : "text-muted hover:text-foreground"}`}
    >
      <Zap className="size-[13px]" strokeWidth={1.8} aria-hidden />
      <span key={s.totalLeft} className="nova-tick">{s.totalLeft}</span>
      {s.plan === "PRO" && <span className="rounded bg-accent/20 px-1 text-[9.5px] font-medium tracking-wide text-accent">PRO</span>}
    </Link>
  );
}
