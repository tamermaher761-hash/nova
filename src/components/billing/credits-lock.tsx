"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Zap } from "lucide-react";
import type { BillingStatus } from "./billing-client";
import { useT } from "@/lib/i18n/client";

/** «3 ساعات و 12 دقيقة» until today's allowance is back. */
function leftText(iso: string, now: number) {
  const mins = Math.max(1, Math.ceil((new Date(iso).getTime() - now) / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!h) return `${m} دقيقة`;
  return m ? `${h} ساعة و ${m} دقيقة` : `${h} ساعة`;
}

const R = 26;
const C = 2 * Math.PI * R;

/**
 * Takes the place of the message box when the credits are gone: the ring empties, a light runs around the edge, and it counts down
 * to when the allowance returns. Sending is impossible while it is here — that is the point.
 */
export function CreditsLock({ status }: { status: BillingStatus }) {
  const tx = useT();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return (
    <div role="status" aria-live="polite" className="nova-lock nova-rise mx-auto max-w-2xl rounded-[1.6rem] p-px">
      <div className="relative flex flex-wrap items-center gap-x-5 gap-y-4 rounded-[calc(1.6rem-1px)] bg-background px-5 py-5 md:px-6">
        <div className="relative grid size-16 shrink-0 place-items-center" aria-hidden>
          <svg viewBox="0 0 64 64" className="absolute inset-0 -rotate-90">
            <circle cx="32" cy="32" r={R} fill="none" stroke="currentColor" strokeWidth="3" className="text-foreground/10" />
            <circle cx="32" cy="32" r={R} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeDasharray={C} className="nova-ring-drain text-accent" style={{ ["--c" as string]: C }} />
          </svg>
          <Zap className="size-[22px] text-accent/80" strokeWidth={1.5} />
        </div>
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-[17px]">{tx("خلص رصيدك حالياً.")}</p>
          <p className="mt-1 text-[13.5px] font-light leading-relaxed text-muted">
            {tx("بيرجع بعد")} <span className="tabular-nums text-foreground">{leftText(status.resetsAt, now)}</span>.{status.plan === "FREE" ? tx("أو كمّل هلق بـ Pro أو برصيد إضافي.") : tx("أو اشتري رصيد إضافي لتكمّل هلق.")}
          </p>
        </div>
        <Link href="/pricing" className="nova-cta shrink-0 px-6 py-2.5 text-[13.5px]">
          {tx("شوف الباقات")}
        </Link>
      </div>
    </div>
  );
}
