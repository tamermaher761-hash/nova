"use client";

import { useActionState, useState, useTransition } from "react";
import { useT } from "@/lib/i18n/client";
import { closeTicketAction, createTicketAction, replyTicketAction, type SupportResult } from "@/server/actions/support";
import type { Thread } from "@/server/support/service";

const field = "w-full min-w-0 rounded-xl border border-line bg-background/40 px-3.5 text-[14px] font-light outline-none transition-[border-color,box-shadow] placeholder:text-faint focus:border-accent/50 focus:shadow-[0_0_0_4px_rgb(91_124_255/0.08)]";
const CATS = [
  ["billing", "الدفع و Pro"],
  ["bug", "مشكلة بالتطبيق"],
  ["account", "حسابي"],
  ["idea", "اقتراح"],
  ["other", "غير ذلك"],
] as const;
const STATUS: Record<string, string> = { OPEN: "بانتظار ردّنا", ANSWERED: "رددنا عليك", CLOSED: "مسكّرة" };

const when = (iso: string, locale: string) => new Date(iso).toLocaleString(locale === "en" ? "en-US" : "ar-u-nu-latn", { dateStyle: "medium", timeStyle: "short" });

function Reply({ id, locale }: { id: string; locale: string }) {
  const t = useT();
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<SupportResult>({ status: "idle" });
  void locale;
  return (
    <div className="mt-4 space-y-2.5">
      <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} rows={3} placeholder={t("اكتب ردّك…")} className={`${field} py-3 leading-7`} />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={pending || text.trim().length < 2}
          onClick={() =>
            start(async () => {
              const r = await replyTicketAction(id, text);
              setMsg(r);
              if (r.status === "ok") setText("");
            })
          }
          className="nova-cta h-10 px-7 text-[13.5px] disabled:opacity-50"
        >
          {pending ? "…" : t("ابعت")}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => start(async () => setMsg(await closeTicketAction(id)))}
          className="h-10 rounded-full border border-line px-5 text-[13px] font-light text-muted transition-colors hover:border-accent/40 hover:text-foreground disabled:opacity-50"
        >
          {t("انحلّت، سكّرها")}
        </button>
        {msg.status !== "idle" && (
          <p role="status" className={`text-sm ${msg.status === "ok" ? "text-accent" : "text-danger"}`}>
            {t(msg.message)}
          </p>
        )}
      </div>
    </div>
  );
}

/** The new-ticket form and the person's tickets, each opening into its thread. */
export function SupportDesk({ threads, openId, locale }: { threads: Thread[]; openId?: string; locale: string }) {
  const t = useT();
  const [state, action, pending] = useActionState<SupportResult, FormData>(createTicketAction, { status: "idle" });
  const [open, setOpen] = useState<string | null>(openId ?? null);

  return (
    <div className="space-y-12">
      <section aria-label={t("رسالة جديدة")}>
        <h2 className="mb-1 text-xl font-light">{t("ما لقيت جوابك؟ اكتبلنا")}</h2>
        <p className="mb-5 text-[13.5px] font-light text-muted">{t("بنرد عليك هون، وبيوصلك إشعار لما نرد.")}</p>
        <form action={action} className="nova-panel space-y-4 p-5 md:p-6">
          <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
            <label className="flex flex-col gap-1.5 text-[13px] font-light text-muted">
              {t("العنوان")}
              <input name="subject" required minLength={3} maxLength={100} placeholder={t("مثلاً: دفعت وما اشتغل Pro")} className={`${field} h-11`} />
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] font-light text-muted">
              {t("النوع")}
              <select name="category" defaultValue="other" className={`${field} h-11`}>
                {CATS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {t(l)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1.5 text-[13px] font-light text-muted">
            {t("شو صار؟")}
            <textarea name="body" required minLength={5} maxLength={2000} rows={5} placeholder={t("اكتب التفاصيل: شو عملت، وشو توقعت، وشو صار.")} className={`${field} py-3 leading-7`} />
          </label>
          <div className="flex flex-wrap items-center gap-4">
            <button type="submit" disabled={pending} className="nova-cta h-11 px-8 text-[14px] disabled:opacity-60">
              {pending ? "…" : t("ابعت")}
            </button>
            {state.status !== "idle" && (
              <p role="status" className={`text-sm ${state.status === "ok" ? "text-accent" : "text-danger"}`}>
                {t(state.message)}
              </p>
            )}
          </div>
        </form>
      </section>

      <section aria-label={t("رسائلي")}>
        <h2 className="mb-4 text-xl font-light">{t("رسائلي")}</h2>
        {threads.length === 0 ? (
          <p className="nova-panel px-6 py-8 text-center text-[14px] font-light text-muted">{t("لسا ما كتبت لنا شي.")}</p>
        ) : (
          <ul className="space-y-3">
            {threads.map((th) => {
              const isOpen = open === th.id;
              const waiting = th.status === "ANSWERED";
              return (
                <li key={th.id} className="nova-panel overflow-hidden">
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : th.id)} className="flex w-full items-center justify-between gap-4 px-5 py-4 text-start">
                    <span className="min-w-0">
                      <span className="block truncate text-[14.5px]">{th.subject}</span>
                      <span className="mt-0.5 block text-[12px] font-light text-faint">{when(th.updatedAt, locale)}</span>
                    </span>
                    <span className={`shrink-0 rounded-full border px-3 py-1 text-[12px] font-light ${waiting ? "border-accent/40 text-foreground" : "border-line text-muted"}`}>{t(STATUS[th.status] ?? th.status)}</span>
                  </button>
                  {isOpen && (
                    <div className="border-t border-line px-5 py-5">
                      <ul className="space-y-3">
                        {th.messages.map((m) => (
                          <li key={m.id} className={`max-w-[88%] rounded-2xl px-4 py-3 text-[14px] font-light leading-7 ${m.fromStaff ? "me-auto border border-accent/25 bg-accent/[0.07]" : "ms-auto bg-foreground/[0.05]"}`}>
                            <p className="mb-1 text-[11.5px] text-faint">
                              {m.fromStaff ? t("الدعم") : t("إنت")} · {when(m.at, locale)}
                            </p>
                            <p className="whitespace-pre-wrap break-words">{m.body}</p>
                          </li>
                        ))}
                      </ul>
                      {th.status === "CLOSED" ? <p className="mt-4 text-[13px] font-light text-muted">{t("هالتذكرة مسكّرة. إذا لسا عندك مشكلة، ابعت رد وبتنفتح من جديد.")}</p> : null}
                      <Reply id={th.id} locale={locale} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
