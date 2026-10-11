"use client";

import Link from "next/link";
import { Check, Clock, X } from "lucide-react";
import { useBilling, untilText } from "./billing-client";
import { Panel } from "@/components/settings/ui";
import { useT } from "@/lib/i18n/client";

const STATUS = { PENDING: { text: "بانتظار التأكيد", icon: Clock, cls: "text-muted" }, APPROVED: { text: "تم التفعيل", icon: Check, cls: "text-accent" }, REJECTED: { text: "مرفوض", icon: X, cls: "text-danger" } } as const;

/** Settings → plan: what you are on, how much of today is left, what you bought, and your open requests. */
export function BillingPanel() {
  const t = useT();
  const b = useBilling();
  if (!b) return <div className="h-48 animate-pulse rounded-[1.25rem] bg-surface/60" />;
  const { status: s, requests } = b;
  const pct = Math.min(100, Math.round((s.usedToday / Math.max(1, s.dailyLimit)) * 100));
  return (
    <div className="flex flex-col gap-4">
      <Panel className="overflow-hidden p-6 md:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="eyebrow">{t("باقتك")}</p>
            <p className="mt-2 flex items-center gap-3 text-3xl font-light">
              {s.planName}
              {s.plan === "PRO" && <span className="rounded-full bg-accent/15 px-3 py-1 text-[11px] font-medium tracking-wide text-accent">PRO</span>}
            </p>
            {s.proUntil && <p className="mt-1.5 text-[13px] font-light text-muted">{t("فعّالة لـ {time} كمان.", { time: untilText(s.proUntil, t) })}</p>}
          </div>
          <Link href="/pricing" className={s.plan === "PRO" ? "nova-cta-ghost px-6 py-2.5 text-[13.5px]" : "nova-cta px-6 py-2.5 text-[13.5px]"}>
            {s.plan === "PRO" ? t("جدّد أو اشتري رصيد") : t("ترقية إلى Pro")}
          </Link>
        </div>

        <div className="mt-7">
          <div className="flex items-baseline justify-between text-[13.5px] font-light">
            <span className="text-muted">{t("رصيد هالفترة")}</span>
            <span className="tabular-nums">
              {s.dailyLeft} <span className="text-faint">/ {s.dailyLimit}</span>
            </span>
          </div>
          <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-foreground/[0.07]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t("الرصيد المستهلك اليوم")}>
            <div key={pct} className={`nova-bar-fill h-full rounded-full ${pct > 85 ? "bg-danger/80" : "bg-gradient-to-l from-accent to-accent/60"}`} style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-2 text-[12.5px] font-light text-faint">{t("بيرجع بعد {time}.", { time: untilText(s.resetsAt, t) })}</p>
        </div>

        <dl className="mt-7 grid grid-cols-2 gap-4 border-t border-line pt-5 text-[13.5px]">
          <div>
            <dt className="font-light text-faint">{t("رصيد مشترى")}</dt>
            <dd className="mt-1 text-xl font-light tabular-nums">{s.packCredits}</dd>
          </div>
          <div>
            <dt className="font-light text-faint">{t("الصور بالرسالة")}</dt>
            <dd className="mt-1 text-xl font-light tabular-nums">{t("حتى {n}", { n: s.maxPhotos })}</dd>
          </div>
        </dl>
      </Panel>

      {requests.length > 0 && (
        <Panel className="divide-y divide-line overflow-hidden">
          <p className="eyebrow px-5 py-4 md:px-6">{t("طلباتك الأخيرة")}</p>
          {requests.map((r) => {
            const st = STATUS[r.status];
            return (
              <div key={r.id} className="nova-row flex items-center justify-between gap-4 px-5 py-4 text-[14px] font-light md:px-6">
                <span>{r.kind === "PRO_MONTH" ? t("اشتراك Pro — شهر") : t("حزمة {n} رصيد", { n: r.credits })}</span>
                <span className={`flex items-center gap-1.5 text-[12.5px] ${st.cls}`}>
                  <st.icon className="size-[14px]" aria-hidden />
                  {t(st.text)}
                </span>
              </div>
            );
          })}
        </Panel>
      )}
    </div>
  );
}
