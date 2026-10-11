"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useT } from "@/lib/i18n/client";

/**
 * «Enter the code» — used for the email code after sign-up, for a forgotten password, and for the authenticator app at sign-in.
 * One big numeric field that the phone fills from the SMS/email suggestion, a resend button with a short cooldown, and a way back.
 */
export function CodeStep({
  title,
  hint,
  length = 6,
  submitLabel,
  onSubmit,
  onResend,
  onBack,
  backLabel,
  inputLabel,
  numeric = true,
}: {
  title: string;
  hint: string;
  length?: number;
  submitLabel: string;
  /** Returns an error message (Arabic) or null when it worked. */
  onSubmit: (code: string) => Promise<string | null>;
  onResend?: () => Promise<string | null>;
  onBack?: () => void;
  backLabel?: string;
  inputLabel?: string;
  numeric?: boolean;
}) {
  const t = useT();
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [cool, setCool] = useState(onResend ? 45 : 0);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);
  useEffect(() => {
    if (cool <= 0) return;
    const id = setTimeout(() => setCool((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cool]);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (code.length < length || pending) return;
    setPending(true);
    setError(null);
    const err = await onSubmit(code);
    setPending(false);
    if (err) {
      setError(err);
      setCode("");
      ref.current?.focus();
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <div>
        <h2 className="text-xl font-light">{title}</h2>
        <p className="mt-2 text-[14px] font-light leading-relaxed text-muted">{hint}</p>
      </div>
      <input
        ref={ref}
        value={code}
        onChange={(e) => {
          const v = numeric ? e.target.value.replace(/\D/g, "") : e.target.value.replace(/\s/g, "");
          setCode(v.slice(0, length));
          if (numeric && v.length >= length) setTimeout(() => (e.target.form as HTMLFormElement | null)?.requestSubmit(), 60);
        }}
        inputMode={numeric ? "numeric" : "text"}
        autoComplete="one-time-code"
        aria-label={inputLabel ?? t("الرمز")}
        dir="ltr"
        maxLength={length}
        placeholder={numeric ? "••••••" : ""}
        className="h-14 w-full rounded-2xl border border-line bg-background/40 text-center text-2xl font-light tracking-[0.5em] tabular-nums outline-none transition-[border-color,box-shadow] placeholder:text-faint focus:border-accent/50 focus:shadow-[0_0_0_4px_rgb(91_124_255/0.1)]"
      />
      {error && (
        <p role="alert" className="nova-shake border-s border-danger ps-3 text-sm text-danger">
          {error}
        </p>
      )}
      {info && <p role="status" className="text-sm text-accent">{info}</p>}
      <button type="submit" disabled={pending || code.length < length} className="nova-cta h-12 w-full disabled:opacity-60 disabled:hover:translate-y-0">
        {pending ? t("لحظة…") : submitLabel}
      </button>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-light text-muted">
        {onResend ? (
          <button
            type="button"
            disabled={cool > 0}
            onClick={async () => {
              setError(null);
              setInfo(null);
              const err = await onResend();
              if (err) setError(err);
              else {
                setInfo(t("بعتنا رمز جديد."));
                setCool(45);
              }
            }}
            className="min-h-10 underline decoration-faint underline-offset-4 transition-colors hover:text-foreground disabled:no-underline disabled:opacity-60"
          >
            {cool > 0 ? t("إعادة الإرسال بعد {n} ث", { n: cool }) : t("ما وصلك الرمز؟ ابعته مرة ثانية")}
          </button>
        ) : (
          <span />
        )}
        {onBack && (
          <button type="button" onClick={onBack} className="min-h-10 transition-colors hover:text-foreground">
            {backLabel ?? t("رجوع")}
          </button>
        )}
      </div>
    </form>
  );
}
