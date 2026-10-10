"use client";

import { useEffect, useState, useTransition } from "react";
import { finishFocusAction } from "@/server/actions/planning";
import type { FocusDTO } from "@/server/services/focus.service";
import { useT } from "@/lib/i18n/client";

export function FocusTimer({ session }: { session: FocusDTO }) {
  const tx = useT();
  const end = new Date(session.startedAt).getTime() + session.plannedMinutes * 60_000;
  const [now, setNow] = useState(() => Date.now());
  const [pending, start] = useTransition();

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const left = Math.max(0, Math.round((end - now) / 1000));
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  const pct = Math.min(100, ((session.plannedMinutes * 60 - left) / (session.plannedMinutes * 60)) * 100);

  return (
    <section>
      <p className="eyebrow">{tx("جلسة تركيز")}</p>
      <p className="mt-2 truncate text-lg font-light">{session.title}</p>
      <p className="mt-3 text-5xl font-extralight tabular-nums tracking-tight" dir="ltr" aria-live="off">
        {mm}:{ss}
      </p>
      <div className="mt-4 h-px overflow-hidden bg-line-strong">
        <div className="h-full bg-accent transition-[width] duration-1000" style={{ width: `${pct}%` }} />
      </div>
      {left === 0 && <p className="mt-3 text-sm">{tx("⏰ خلص الوقت! كيف مشي الحال؟")}</p>}
      <div className="mt-4 flex gap-2">
        {session.taskId && (
          <button type="button" disabled={pending} onClick={() => start(() => finishFocusAction(session.id, true))} className="h-10 flex-1 rounded-full bg-foreground text-sm text-background">
            {tx("✓ خلصت المهمة")}
          </button>
        )}
        <button type="button" disabled={pending} onClick={() => start(() => finishFocusAction(session.id, false))} className="h-10 flex-1 rounded-full border border-line-strong text-sm text-muted hover:text-foreground">
          {tx("وقّف الجلسة")}
        </button>
      </div>
    </section>
  );
}
