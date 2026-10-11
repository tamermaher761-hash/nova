"use client";

import { Play } from "lucide-react";
import { useState, useTransition } from "react";
import { DateTime } from "luxon";
import { startFocusAction, whatNowAction, type WhatNowResult } from "@/server/actions/planning";
import { formatMinutes } from "@/lib/format/due";
import { useT } from "@/lib/i18n/client";
import { Arrow } from "@/components/shell/arrow";

export function WhatNow({ timezone }: { timezone: string }) {
  const t = useT();
  const [result, setResult] = useState<WhatNowResult | null>(null);
  const [pending, start] = useTransition();

  const ask = () => start(async () => setResult(await whatNowAction()));
  const focus = (taskId: string | null, minutes: number) => start(async () => startFocusAction(taskId, minutes));

  const top = result?.suggestions[0];
  return (
    <section>
      <button
        type="button"
        onClick={ask}
        disabled={pending}
        className="group flex h-12 w-full items-center justify-between rounded-full border border-line-strong px-6 text-[15px] transition-colors duration-300 hover:border-accent hover:text-accent disabled:opacity-60"
      >
        <span>{pending && !result ? t("لحظة، عم فكّر…") : t("شو الأنسب أعمله هلق؟")}</span>
        <Arrow className="" />
      </button>

      {result && (
        <div className="nova-rise mt-6 flex flex-col gap-3" aria-live="polite">
          <p className="text-sm text-muted">
            {result.busyWith
              ? t("هلق عندك: {busyWith}", { busyWith: result.busyWith })
              : result.outsideWorkingHours
                ? t("هلق برّا ساعات شغلك. إذا حابب تنجز شي، هاد الأنسب:")
              : result.nextEvent
                ? t("عندك {v1} فاضيين قبل {title} ({v3})", { v1: formatMinutes(result.availableMinutes, t), title: result.nextEvent.title, v3: DateTime.fromISO(result.nextEvent.startAt, { zone: timezone }).setLocale("ar").toFormat("h:mm a") })
                : t("عندك {v1} فاضيين لآخر اليوم", { v1: formatMinutes(result.availableMinutes) })}
          </p>

          {!top ? (
            <p className="text-sm text-muted">{t("ما في مهام مفتوحة. استريح، أو احكي لـ Oplex شو بدك تنجز.")}</p>
          ) : (
            <>
              <div className="border-t border-line pt-4">
                <p className="eyebrow">{t("اقتراحي")}</p>
                <p className="mt-2 text-lg font-light">{top.title}</p>
                <p className="mt-1 text-xs text-faint">
                  {top.reasons.join(" · ")} · {formatMinutes(top.minutes, t)}
                </p>
                <button
                  type="button"
                  onClick={() => focus(top.id, Math.min(top.minutes, result.availableMinutes || top.minutes))}
                  disabled={pending}
                  className="mt-4 flex h-10 items-center gap-2 rounded-full bg-accent px-5 text-sm text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-60"
                >
                  <Play className="size-3.5" strokeWidth={1.6} aria-hidden /> {t("ابدأ جلسة تركيز")}
                </button>
              </div>
              {result.suggestions.slice(1).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => focus(s.id, s.minutes)}
                  className="flex items-center justify-between gap-3 border-t border-line py-3 text-start text-sm text-muted transition-colors hover:text-foreground"
                >
                  <span className="min-w-0 truncate">{s.title}</span>
                  <span className="shrink-0 text-xs text-faint">{formatMinutes(s.minutes, t)}</span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </section>
  );
}
