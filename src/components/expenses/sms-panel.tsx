"use client";

import { useState, useTransition } from "react";
import { Check, Copy, KeyRound, Trash2 } from "lucide-react";
import { createIngestTokenAction, importSmsAction, revokeIngestTokenAction } from "@/server/actions/expenses";
import { useLocale, useT } from "@/lib/i18n/client";
import { formatMoney } from "@/lib/expense-ui";
import { ghostButton, inputClass, primaryButton } from "@/components/settings/ui";

type Token = { id: string; name: string; createdAt: string; lastUsedAt: string | null };

/** Bank messages: paste one now, or connect the phone so each new one arrives by itself. */
export function SmsPanel({ tokens }: { tokens: Token[] }) {
  const t = useT();
  const locale = useLocale();
  const [pending, start] = useTransition();
  const [text, setText] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const endpoint = typeof window === "undefined" ? "" : `${window.location.origin}/api/expenses/sms`;

  function paste() {
    if (text.trim().length < 5) return;
    setResult(null);
    start(async () => {
      const r = await importSmsAction(text);
      if (r.status === "added") {
        setText("");
        setResult(t("انضافت: {a} {c}{m}", { a: formatMoney(r.expense.amount, locale), c: r.expense.currency, m: r.expense.merchant ? ` — ${r.expense.merchant}` : "" }));
      } else if (r.status === "duplicate") setResult(t("هاي الرسالة انضافت من قبل."));
      else if (r.status === "limit") setResult(t("كثير محاولات. جرّب بعد شوي."));
      else setResult(r.reason === "otp" ? t("هاي رسالة رمز تحقق، تجاهلتها.") : t("ما لقيت عملية مالية بهالرسالة."));
    });
  }

  function make() {
    setError(null);
    start(async () => {
      const r = await createIngestTokenAction("Phone");
      if (r.ok) setSecret(r.token);
      else setError(t(r.error));
    });
  }

  const copy = async (what: string, key: string) => {
    try {
      await navigator.clipboard.writeText(what);
      setCopied(key);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      /* the text is on screen */
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h3 className="text-[15px] font-normal">{t("ألصق رسالة من البنك")}</h3>
        <p className="mt-1 text-[13px] font-light leading-relaxed text-faint">{t("بقرأ المبلغ والمكان والتاريخ وبضيفها مصروف. ما بحتفظ بنص الرسالة نفسه.")}</p>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1500} placeholder={t("مثلاً: تمت عملية شراء بقيمة 8.250 دينار لدى …")} aria-label={t("رسالة البنك")} className={`${inputClass} mt-3 h-auto py-3 leading-relaxed`} />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" onClick={paste} disabled={pending || text.trim().length < 5} className={primaryButton}>
            {pending ? "…" : t("أضفها")}
          </button>
          {result && (
            <p role="status" className="text-sm text-muted">
              {result}
            </p>
          )}
        </div>
      </div>

      <div className="border-t border-line pt-7">
        <h3 className="text-[15px] font-normal">{t("اربط جوالك (تلقائي)")}</h3>
        <p className="mt-1 text-[13px] font-light leading-relaxed text-faint">
          {t("المواقع ما بتقدر تقرأ رسائلك. فجوالك هو اللي بيبعت رسائل البنك لـ Oplex: بتعمل أتمتة مرة وحدة، وبعدها كل رسالة بنك بتنضاف لحالها. بنستخدم مفتاح سري خاص فيك (بتقدر تلغيه بأي وقت).")}
        </p>

        {secret ? (
          <div className="mt-4 rounded-2xl border border-accent/30 bg-accent/[0.05] p-4">
            <p className="text-[13.5px]">{t("هاد مفتاحك. انسخه هلق: ما رح نعرضه مرة ثانية.")}</p>
            <p dir="ltr" className="mt-3 select-all break-all rounded-xl bg-background/60 p-3 font-mono text-[13px]">
              {secret}
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <button type="button" onClick={() => void copy(secret, "key")} className={`${ghostButton} inline-flex items-center gap-2`}>
                {copied === "key" ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied === "key" ? t("اننسخ") : t("انسخ المفتاح")}
              </button>
              <button type="button" onClick={() => setSecret(null)} className={ghostButton}>
                {t("نسخته")}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={make} disabled={pending || tokens.length >= 3} className={`${ghostButton} mt-4 inline-flex items-center gap-2`}>
            <KeyRound className="size-4" strokeWidth={1.6} aria-hidden /> {t("أنشئ مفتاح لجوالي")}
          </button>
        )}
        {error && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        )}

        {tokens.length > 0 && (
          <ul className="mt-4 divide-y divide-line rounded-2xl border border-line">
            {tokens.map((k) => (
              <li key={k.id} className="flex items-center justify-between gap-3 px-4 py-3 text-[13.5px]">
                <span className="font-light">
                  {k.name} <span className="text-faint">· {k.lastUsedAt ? t("آخر استخدام {d}", { d: new Date(k.lastUsedAt).toLocaleDateString(locale === "ar" ? "ar-JO-u-nu-latn" : "en-US") }) : t("لسا ما انستخدم")}</span>
                </span>
                <button type="button" onClick={() => start(() => revokeIngestTokenAction(k.id))} aria-label={t("إلغاء المفتاح")} className="grid size-9 place-items-center text-faint transition hover:text-danger">
                  <Trash2 className="size-[15px]" strokeWidth={1.4} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-6 flex flex-col gap-3">
          <details className="rounded-2xl border border-line px-4 py-3">
            <summary className="cursor-pointer text-[14px] font-light">{t("آيفون (Shortcuts)")}</summary>
            <ol className="mt-3 list-decimal ps-5 text-[13px] font-light leading-7 text-muted">
              <li>{t("افتح تطبيق «الاختصارات» ← «أتمتة» ← «أتمتة شخصية جديدة» ← «رسالة».")}</li>
              <li>{t("اختار المُرسِل أو كلمة بالرسالة (اسم البنك) وفعّل «تشغيل فوراً».")}</li>
              <li>{t("أضف إجراء «الحصول على محتويات URL»: الطريقة POST، والعنوان اللي تحت.")}</li>
              <li>{t("الترويسة Authorization بقيمة «Bearer » ثم مفتاحك. الجسم JSON: المفتاح text والقيمة نص «الرسالة» من متغير الإدخال.")}</li>
            </ol>
          </details>
          <details className="rounded-2xl border border-line px-4 py-3">
            <summary className="cursor-pointer text-[14px] font-light">{t("أندرويد (MacroDroid أو Tasker)")}</summary>
            <ol className="mt-3 list-decimal ps-5 text-[13px] font-light leading-7 text-muted">
              <li>{t("أنشئ ماكرو: المُشغّل «استلام رسالة SMS» (من البنك).")}</li>
              <li>{t("الإجراء «طلب HTTP»: POST على العنوان اللي تحت.")}</li>
              <li>{t("الترويسة Authorization بقيمة «Bearer » ثم مفتاحك. الجسم JSON: المفتاح text والقيمة نص الرسالة.")}</li>
            </ol>
          </details>
          <div dir="ltr" className="rounded-2xl bg-foreground/[0.04] p-4 font-mono text-[12.5px] leading-6">
            <div className="flex items-center justify-between gap-3">
              <span className="break-all">POST {endpoint}</span>
              <button type="button" onClick={() => void copy(endpoint, "url")} aria-label={t("انسخ العنوان")} className="grid size-8 shrink-0 place-items-center text-faint transition hover:text-foreground">
                {copied === "url" ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
              </button>
            </div>
            <div className="break-all text-muted">Authorization: Bearer oplx_…</div>
            <div className="break-all text-muted">{`{"text": "…"}`}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
