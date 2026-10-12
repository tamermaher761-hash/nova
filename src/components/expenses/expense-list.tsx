"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Trash2, Smartphone, Sparkles } from "lucide-react";
import { DateTime } from "luxon";
import { deleteExpenseAction } from "@/server/actions/expenses";
import type { ExpenseDTO } from "@/server/services/expense.service";
import { useLocale, useT } from "@/lib/i18n/client";
import { CATEGORY_LABEL, formatMoney } from "@/lib/expense-ui";

/** The month's entries, newest first, grouped by day. */
export function ExpenseList({ items, today }: { items: ExpenseDTO[]; today: string }) {
  const t = useT();
  const locale = useLocale();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState<string | null>(null);

  const [shown, remove] = useOptimistic(items, (state, id: string) => state.filter((e) => e.id !== id)); // a deleted line is gone at once

  const days = [...new Set(shown.map((e) => e.date))];
  const label = (d: string) => (d === today ? t("اليوم") : DateTime.fromISO(d).setLocale(locale).toFormat("cccc d LLLL"));

  return (
    <div className="flex flex-col gap-7">
      {days.map((d) => (
        <section key={d}>
          <h3 className="eyebrow mb-2">{label(d)}</h3>
          <ul className="nova-panel divide-y divide-line overflow-hidden">
            {shown
              .filter((e) => e.date === d)
              .map((e) => (
                <li key={e.id} className="nova-row flex items-center gap-3 px-5 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-light">{e.merchant || t(CATEGORY_LABEL[e.category])}</p>
                    <p className="mt-0.5 flex items-center gap-2 text-xs text-faint">
                      <span>{t(CATEGORY_LABEL[e.category])}</span>
                      <span dir="ltr">{e.time}</span>
                      {e.source === "SMS" && <Smartphone className="size-3.5" strokeWidth={1.5} aria-label={t("من رسالة البنك")} />}
                      {e.source === "AI_CHAT" && <Sparkles className="size-3.5" strokeWidth={1.5} aria-label={t("من المحادثة")} />}
                    </p>
                  </div>
                  <p dir="ltr" className={`shrink-0 text-[15px] tabular-nums ${e.kind === "INCOME" ? "text-accent" : ""}`}>
                    {e.kind === "INCOME" ? "+" : "−"}
                    {formatMoney(e.amount, locale)} <span className="text-xs text-faint">{e.currency}</span>
                  </p>
                  {confirm === e.id ? (
                    <button type="button" disabled={pending} onClick={() => start(async () => { remove(e.id); setConfirm(null); await deleteExpenseAction(e.id); })} className="h-9 rounded-full border border-danger/50 px-3 text-xs text-danger">
                      {t("احذف")}
                    </button>
                  ) : (
                    <button type="button" onClick={() => setConfirm(e.id)} aria-label={t("حذف")} className="grid size-9 place-items-center text-faint transition hover:text-foreground">
                      <Trash2 className="size-[15px]" strokeWidth={1.4} aria-hidden />
                    </button>
                  )}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
