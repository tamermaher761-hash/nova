"use client";

import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { Summary } from "@/server/services/expense.service";
import { useLocale, useT } from "@/lib/i18n/client";
import { CATEGORY_LABEL, formatMoney } from "@/lib/expense-ui";

/** The month at a glance: what was spent (against last month), what came in, where it went. */
export function MonthSummary({ summary, previous }: { summary: Summary; previous: Record<string, number> }) {
  const t = useT();
  const locale = useLocale();
  const main = summary.currencies[0];
  if (!main) return null;
  const before = previous[main.currency] ?? 0;
  const change = before > 0 ? Math.round(((main.spent - before) / before) * 100) : null;

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_1.2fr]">
      <div className="nova-panel p-6 md:p-7">
        <p className="eyebrow">{t("صرفت هالشهر")}</p>
        <p dir="ltr" className="mt-3 text-5xl font-extralight tabular-nums tracking-tight">
          {formatMoney(main.spent, locale)} <span className="text-lg text-faint">{main.currency}</span>
        </p>
        {change !== null && (
          <p className={`mt-3 inline-flex items-center gap-1.5 text-[13px] ${change > 0 ? "text-danger" : "text-accent"}`}>
            {change > 0 ? <ArrowUpRight className="size-4" strokeWidth={1.6} aria-hidden /> : <ArrowDownRight className="size-4" strokeWidth={1.6} aria-hidden />}
            {t("{pct}% عن الشهر الماضي", { pct: Math.abs(change) })}
          </p>
        )}
        <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-line pt-5 text-sm">
          <div>
            <dt className="text-faint">{t("دخل")}</dt>
            <dd dir="ltr" className="mt-1 tabular-nums">
              {formatMoney(main.income, locale)}
            </dd>
          </div>
          <div>
            <dt className="text-faint">{t("المعدّل اليومي")}</dt>
            <dd dir="ltr" className="mt-1 tabular-nums">
              {formatMoney(main.perDay, locale)}
            </dd>
          </div>
        </dl>
        {summary.currencies.slice(1).map((c) => (
          <p key={c.currency} dir="ltr" className="mt-4 text-sm tabular-nums text-muted">
            + {formatMoney(c.spent, locale)} {c.currency}
          </p>
        ))}
      </div>

      <div className="nova-panel p-6 md:p-7">
        <p className="eyebrow">{t("وين راحت")}</p>
        <ul className="mt-4 flex flex-col gap-3.5">
          {main.byCategory.slice(0, 6).map((c) => (
            <li key={c.category}>
              <div className="flex items-baseline justify-between gap-3 text-[14px] font-light">
                <span>{t(CATEGORY_LABEL[c.category])}</span>
                <span dir="ltr" className="tabular-nums text-muted">
                  {formatMoney(c.amount, locale)} · {c.share}%
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-foreground/[0.06]" role="presentation">
                <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(3, c.share)}%` }} />
              </div>
            </li>
          ))}
          {!main.byCategory.length && <li className="text-sm text-faint">{t("ما في مصاريف بهالشهر لسا.")}</li>}
        </ul>
        {main.topMerchants.length > 0 && (
          <p className="mt-5 border-t border-line pt-4 text-[13px] font-light leading-relaxed text-muted">
            {t("أكثر مكان: {m}", { m: `${main.topMerchants[0].merchant} (${formatMoney(main.topMerchants[0].amount, locale)})` })}
          </p>
        )}
      </div>
    </div>
  );
}
