"use client";

import { useEffect, useState } from "react";
import { Wrench } from "lucide-react";
import { useT } from "@/lib/i18n/client";

function leftText(until: string, now: number) {
  const mins = Math.ceil((new Date(until).getTime() - now) / 60_000);
  if (mins <= 0) return null;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!h) return `${m} دقيقة`;
  return m ? `${h} ساعة و ${m} دقيقة` : `${h} ساعة`;
}

/** Takes the place of the message box while the owner has paused the chat: the same running light as the credits lock, with a countdown if there is an estimate. */
export function MaintenanceLock({ message, until }: { message: string; until: string | null }) {
  const tx = useT();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const left = until ? leftText(until, now) : null;
  return (
    <div role="status" aria-live="polite" className="nova-lock nova-rise mx-auto max-w-2xl rounded-[1.6rem] p-px">
      <div className="relative flex items-center gap-5 rounded-[calc(1.6rem-1px)] bg-background px-5 py-5 md:px-6">
        <span className="nova-badge shrink-0" aria-hidden>
          <Wrench strokeWidth={1.5} className="nova-wrench" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[17px]">{tx("Oplex بالصيانة.")}</p>
          <p className="mt-1 text-[13.5px] font-light leading-relaxed text-muted">
            {message}
            {left ? (
              <>
                {" "}
                {tx("منرجع بعد حوالي")} <span className="tabular-nums text-foreground">{left}</span>.
              </>
            ) : until ? (
              tx("منرجع بأي لحظة.")
            ) : null}
          </p>
        </div>
      </div>
    </div>
  );
}
