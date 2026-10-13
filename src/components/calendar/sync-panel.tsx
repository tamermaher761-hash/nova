"use client";

import { useRef, useState, useTransition } from "react";
import { Check, Copy, Download, KeyRound, Trash2, Upload } from "lucide-react";
import { createCalendarFeedAction, importIcsAction, revokeCalendarFeedAction } from "@/server/actions/calendar";
import { useLocale, useT } from "@/lib/i18n/client";
import { ghostButton } from "@/components/settings/ui";

type Feed = { id: string; name: string; lastUsedAt: string | null };

/** Calendar sync: subscribe from Google / Apple / Outlook (live), download the file, or import one. */
export function SyncPanel({ feeds }: { feeds: Feed[] }) {
  const t = useT();
  const locale = useLocale();
  const [pending, start] = useTransition();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const make = () =>
    start(async () => {
      setError(null);
      const r = await createCalendarFeedAction();
      if (r.ok) setUrl(`${window.location.origin}/api/calendar/feed/${r.token}.ics`);
      else setError(t(r.error));
    });

  const upload = (f: File | undefined) => {
    if (!f) return;
    setNote(null);
    setError(null);
    start(async () => {
      const form = new FormData();
      form.append("file", f);
      const r = await importIcsAction(form);
      if (file.current) file.current.value = "";
      if (!r.ok) return setError(t(r.error));
      const { created, skipped, simplified, failed } = r.result;
      setNote(t("انضاف {created} موعد · تخطّيت {skipped} (موجود أو ملغي){more}", { created, skipped, more: `${simplified ? ` · ${t("{n} تكرار انبسّط", { n: simplified })}` : ""}${failed ? ` · ${t("{n} فشل", { n: failed })}` : ""}` }));
    });
  };

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* the address is on screen */
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h3 className="text-[15px] font-normal">{t("اشترك بتقويمك من جوالك أو Google")}</h3>
        <p className="mt-1 text-[13px] font-light leading-relaxed text-faint">{t("بتحصل على رابط خاص. بتضيفه مرة وحدة لتقويم جوالك، وبعدها كل مواعيدك (المتكررة والتذكيرات كمان) بتتحدّث لحالها.")}</p>

        {url ? (
          <div className="mt-4 rounded-2xl border border-accent/30 bg-accent/[0.05] p-4">
            <p className="text-[13.5px]">{t("هاد رابطك. انسخه هلق: ما رح نعرضه مرة ثانية.")}</p>
            <p dir="ltr" className="mt-3 select-all break-all rounded-xl bg-background/60 p-3 font-mono text-[12.5px]">
              {url}
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <button type="button" onClick={() => void copy()} className={`${ghostButton} inline-flex items-center gap-2`}>
                {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? t("اننسخ") : t("انسخ الرابط")}
              </button>
              <a href={url.replace(/^https?:/, "webcal:")} className={`${ghostButton} inline-flex items-center gap-2`}>
                {t("افتحه بتقويم الجهاز")}
              </a>
              <button type="button" onClick={() => setUrl(null)} className={ghostButton}>
                {t("نسخته")}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={make} disabled={pending || feeds.length >= 3} className={`${ghostButton} mt-4 inline-flex items-center gap-2`}>
            <KeyRound className="size-4" strokeWidth={1.6} aria-hidden /> {t("أنشئ رابط اشتراك")}
          </button>
        )}

        {feeds.length > 0 && (
          <ul className="mt-4 divide-y divide-line rounded-2xl border border-line">
            {feeds.map((k) => (
              <li key={k.id} className="flex items-center justify-between gap-3 px-4 py-3 text-[13.5px]">
                <span className="font-light">
                  {k.name} <span className="text-faint">· {k.lastUsedAt ? t("آخر قراءة {d}", { d: new Date(k.lastUsedAt).toLocaleDateString(locale === "ar" ? "ar-JO-u-nu-latn" : "en-US") }) : t("لسا ما انقرأ")}</span>
                </span>
                <button type="button" onClick={() => start(() => revokeCalendarFeedAction(k.id))} aria-label={t("إلغاء الرابط")} className="grid size-9 place-items-center text-faint transition hover:text-danger">
                  <Trash2 className="size-[15px]" strokeWidth={1.4} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-5 flex flex-col gap-3">
          <details className="rounded-2xl border border-line px-4 py-3">
            <summary className="cursor-pointer text-[14px] font-light">{t("Google Calendar")}</summary>
            <p className="mt-3 text-[13px] font-light leading-7 text-muted">{t("من الكمبيوتر: «تقاويم أخرى» ← «+» ← «من عنوان URL» ← الصق الرابط. (من الجوال ما بتنضاف: افتحها من الكمبيوتر مرة وحدة.)")}</p>
          </details>
          <details className="rounded-2xl border border-line px-4 py-3">
            <summary className="cursor-pointer text-[14px] font-light">{t("آيفون / Apple Calendar")}</summary>
            <p className="mt-3 text-[13px] font-light leading-7 text-muted">{t("الإعدادات ← التقويم ← الحسابات ← إضافة حساب ← أخرى ← «إضافة تقويم مشترك» ← الصق الرابط. أو اضغط «افتحه بتقويم الجهاز».")}</p>
          </details>
          <details className="rounded-2xl border border-line px-4 py-3">
            <summary className="cursor-pointer text-[14px] font-light">{t("Outlook")}</summary>
            <p className="mt-3 text-[13px] font-light leading-7 text-muted">{t("«إضافة تقويم» ← «اشتراك من الويب» ← الصق الرابط.")}</p>
          </details>
        </div>
        <p className="mt-3 text-[12.5px] font-light text-faint">{t("أي حدا معه الرابط بيقدر يشوف مواعيدك. ألغيه من هون بأي وقت. Google ممكن يتأخر ساعات بالتحديث.")}</p>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-7">
        <a href="/api/calendar/export" className={`${ghostButton} inline-flex items-center gap-2`}>
          <Download className="size-4" strokeWidth={1.6} aria-hidden /> {t("نزّل ملف .ics")}
        </a>
        <input ref={file} type="file" accept=".ics,text/calendar" onChange={(e) => upload(e.target.files?.[0])} className="sr-only" id="ics-file" />
        <button type="button" disabled={pending} onClick={() => file.current?.click()} className={`${ghostButton} inline-flex items-center gap-2`}>
          <Upload className="size-4" strokeWidth={1.6} aria-hidden /> {pending ? "…" : t("استورد من ملف .ics")}
        </button>
        {note && (
          <p role="status" className="text-sm text-muted">
            {note}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
