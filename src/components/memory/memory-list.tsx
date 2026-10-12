"use client";

import { Brain, Pencil, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/shell/page-kit";
import { useOptimistic, useState, useTransition } from "react";
import { DateTime } from "luxon";
import { deleteMemoryAction, updateMemoryAction } from "@/server/actions/planning";
import type { MemoryDTO } from "@/server/services/memory.service";
import { useLocale, useT } from "@/lib/i18n/client";

const CATEGORY: Record<string, string> = { PREFERENCE: "تفضيل", ROUTINE: "روتين", FACT: "معلومة", GOAL: "هدف", RELATIONSHIP: "علاقات", EPISODE: "موقف", OTHER: "أخرى" };

export function MemoryList({ items }: { items: MemoryDTO[] }) {
  const t = useT();
  const locale = useLocale();
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // The edit / removal shows at once; the server catches up (and puts it back if it failed).
  const [shown, apply] = useOptimistic(items, (state, c: { id: string; removed?: boolean; content?: string }) => (c.removed ? state.filter((m) => m.id !== c.id) : state.map((m) => (m.id === c.id ? { ...m, content: c.content ?? m.content } : m))));

  if (!shown.length)
    return <EmptyState icon={<Brain strokeWidth={1.4} />} title={t("لسا ما بتذكّر شي عنك.")} hint={t("احكيلي عن روتينك أو تفضيلاتك بالمحادثة، وأنا بسألك قبل ما أحفظ أي شي.")} />;

  return (
    <ul className="nova-panel divide-y divide-line overflow-hidden">
      {shown.map((m, i) => (
        <li key={m.id} style={{ ["--i" as string]: i }} className="nova-item nova-row group px-5 py-5 md:px-6">
          {editing === m.id ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const content = String(new FormData(e.currentTarget).get("content") ?? "");
                start(async () => {
                  apply({ id: m.id, content });
                  setEditing(null);
                  await updateMemoryAction(m.id, content);
                });
              }}
              className="flex flex-col gap-2"
            >
              <textarea name="content" defaultValue={m.content} rows={2} maxLength={300} className="rounded-lg border border-line bg-surface p-3 text-[15px] outline-none focus:border-line-strong" />
              <div className="flex gap-2">
                <button type="submit" disabled={pending} className="h-9 rounded-full bg-accent px-5 text-sm text-accent-ink">{t("حفظ")}</button>
                <button type="button" onClick={() => setEditing(null)} className="h-9 px-4 text-sm text-muted hover:text-foreground">{t("إلغاء")}</button>
              </div>
            </form>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <p className="text-[16px] font-light leading-relaxed">{m.content}</p>
                <div className="flex shrink-0 gap-1">
                  <button type="button" onClick={() => setEditing(m.id)} aria-label={t("تعديل")} className="grid size-9 place-items-center text-faint opacity-100 transition hover:text-foreground md:opacity-0 md:group-hover:opacity-100">
                    <Pencil className="size-[15px]" strokeWidth={1.4} aria-hidden />
                  </button>
                  {confirm === m.id ? (
                    <button type="button" disabled={pending} onClick={() => start(async () => { apply({ id: m.id, removed: true }); setConfirm(null); await deleteMemoryAction(m.id); })} className="h-9 rounded-full border border-danger/50 px-4 text-xs text-danger">
                      {t("احذف نهائيًا")}
                    </button>
                  ) : (
                    <button type="button" onClick={() => setConfirm(m.id)} aria-label={t("حذف")} className="grid size-9 place-items-center text-faint opacity-100 transition hover:text-foreground md:opacity-0 md:group-hover:opacity-100">
                      <Trash2 className="size-[15px]" strokeWidth={1.4} aria-hidden />
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-faint">
                <span>{t(CATEGORY[m.category] ?? m.category)}</span>
                {m.person && <span>{m.person}</span>}
                {m.happenedOn && <span>{DateTime.fromISO(m.happenedOn).setLocale(locale).toFormat("d LLLL yyyy")}</span>}
                {m.reason && <span>{t("ليش: {reason}", { reason: m.reason })}</span>}
                <span>{DateTime.fromISO(m.createdAt).setLocale(locale).toFormat("d LLLL yyyy")}</span>
              </p>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
