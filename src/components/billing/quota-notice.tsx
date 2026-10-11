"use client";

import Link from "next/link";
import { Lock, Zap } from "lucide-react";
import { untilText, type BillingStatus } from "./billing-client";
import { useT } from "@/lib/i18n/client";

type Parsed = { error: "QUOTA"; cost: number; status: BillingStatus } | { error: "PLAN_LIMIT"; reason: "photos"; max: number; plan: "FREE" | "PRO" } | { error: "PLAN_LIMIT"; reason: "model"; plan: "FREE" | "PRO" };

/** The chat's error text is the server's JSON; this turns a «not enough credits» / «Pro only» answer into something useful, or null. */
export function parseQuotaError(message: string | undefined): Parsed | null {
  if (!message || !/QUOTA|PLAN_LIMIT/.test(message)) return null;
  try {
    const j = JSON.parse(message.slice(message.indexOf("{"))) as Parsed;
    return j.error === "QUOTA" || j.error === "PLAN_LIMIT" ? j : null;
  } catch {
    return null;
  }
}

/** What to show in the chat when a message could not be sent because of the plan. */
export function QuotaNotice({ error }: { error: Parsed }) {
  const t = useT();
  const out = error.error === "QUOTA";
  return (
    <div role="alert" className="nova-rise nova-panel relative mt-8 overflow-hidden p-6">
      <div aria-hidden className="pointer-events-none absolute -top-16 start-1/2 h-32 w-64 -translate-x-1/2 rounded-full bg-accent/15 blur-3xl" />
      <div className="relative flex items-start gap-4">
        <span className="nova-badge shrink-0" aria-hidden>
          {out ? <Zap strokeWidth={1.6} /> : <Lock strokeWidth={1.6} />}
        </span>
        <div className="min-w-0 flex-1">
          {out ? (
            <>
              <p className="text-[17px]">{t("خلص رصيدك حالياً.")}</p>
              <p className="mt-1.5 text-[14px] font-light leading-relaxed text-muted">
                {t("هالرسالة بدها {cost} رصيد وباقي {left}. بيرجع رصيدك بعد {time}.", { cost: error.cost, left: error.status.totalLeft, time: untilText(error.status.resetsAt, t) })}
                {error.status.plan === "FREE" ? t("أو كمّل الآن بـ Pro، أو اشتري رصيد إضافي.") : t("اشتري رصيد إضافي لتكمّل الآن.")}
              </p>
            </>
          ) : error.reason === "model" ? (
            <>
              <p className="text-[17px]">{t("Oplex Pro لمشتركي Pro.")}</p>
              <p className="mt-1.5 text-[14px] font-light leading-relaxed text-muted">{t("فعّل Pro لتستخدمه، أو كمّل مع Oplex العادي.")}</p>
            </>
          ) : (
            <>
              <p className="text-[17px]">{t("الباقة المجانية حدّها {n} صور بالرسالة.", { n: error.max })}</p>
              <p className="mt-1.5 text-[14px] font-light leading-relaxed text-muted">{t("ابعت {n} صور أو أقل، أو فعّل Pro لتبعت لـ 20 صورة مرة وحدة.", { n: error.max })}</p>
            </>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href="/pricing" className="nova-cta px-6 py-2.5 text-[13.5px]">
              {t("شوف الباقات")}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
