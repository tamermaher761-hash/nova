"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { addExpenseAction } from "@/server/actions/expenses";
import { useT } from "@/lib/i18n/client";
import { CATEGORY_LABEL, CATEGORY_ORDER } from "@/lib/expense-ui";
import { inputClass, primaryButton } from "@/components/settings/ui";

/** The quick form: an amount, where, what kind. Said to Oplex in chat works too («صرفت 5 دنانير قهوة»). */
export function AddExpense({ today }: { today: string }) {
  const t = useT();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<"EXPENSE" | "INCOME">("EXPENSE");
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const amount = Number(String(f.get("amount") ?? "").replace(",", "."));
    if (!(amount > 0)) return setError(t("اكتب المبلغ."));
    setError(null);
    start(async () => {
      const r = await addExpenseAction({ amount, kind, merchant: String(f.get("merchant") ?? "").trim(), category: String(f.get("category") ?? "OTHER"), date: String(f.get("date") ?? today), currency: "" });
      if (!r.ok) return setError(t(r.error));
      form.reset();
    });
  }

  const tab = (k: "EXPENSE" | "INCOME", label: string) => (
    <button type="button" onClick={() => setKind(k)} aria-pressed={kind === k} className={`h-9 rounded-full border px-4 text-[13px] font-light transition-colors ${kind === k ? "border-accent/50 bg-accent/15 text-foreground" : "border-line text-muted hover:text-foreground"}`}>
      {label}
    </button>
  );

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex gap-2">
        {tab("EXPENSE", t("مصروف"))}
        {tab("INCOME", t("دخل"))}
      </div>
      <div className="grid gap-3 sm:grid-cols-[8rem_1fr_11rem]">
        <input name="amount" inputMode="decimal" dir="ltr" placeholder="0.000" aria-label={t("المبلغ")} className={inputClass} />
        <input name="merchant" maxLength={80} placeholder={t("وين / لمين؟ (مثلاً: سوبرماركت)")} aria-label={t("المكان")} className={inputClass} />
        <select name="category" defaultValue="OTHER" aria-label={t("النوع")} className={inputClass}>
          {CATEGORY_ORDER.map((c) => (
            <option key={c} value={c}>
              {t(CATEGORY_LABEL[c])}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <input name="date" type="date" defaultValue={today} max={today} dir="ltr" aria-label={t("التاريخ")} className={`${inputClass} w-auto`} />
        <button type="submit" disabled={pending} className={`${primaryButton} inline-flex items-center gap-2`}>
          <Plus className="size-4" strokeWidth={1.8} aria-hidden /> {pending ? "…" : t("أضف")}
        </button>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}
