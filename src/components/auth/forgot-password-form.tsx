"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Lock, Mail } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { useT } from "@/lib/i18n/client";
import { authMessage } from "./messages";

const field = "h-12 w-full min-w-0 rounded-2xl border border-line bg-background/40 px-4 text-[15px] font-light outline-none transition-[border-color,box-shadow] placeholder:text-faint focus:border-accent/50 focus:shadow-[0_0_0_4px_rgb(91_124_255/0.1)]";

/** Forgot your password: type your email → a 6-digit code arrives → type it with a new password. Every other device is signed out by the reset. */
export function ForgotPasswordForm() {
  const t = useT();
  const router = useRouter();
  const [step, setStep] = useState<"email" | "reset" | "done">("email");
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cool, setCool] = useState(0);

  useEffect(() => {
    if (cool <= 0) return;
    const id = setTimeout(() => setCool((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cool]);
  useEffect(() => {
    if (step !== "done") return;
    const id = setTimeout(() => router.replace("/sign-in"), 2200);
    return () => clearTimeout(id);
  }, [step, router]);

  async function send(e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    const value = (email || String(new FormData(e?.currentTarget).get("email") ?? "")).trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(value)) return setError(t("اكتب بريد صحيح."));
    setPending(true);
    setError(null);
    const { error: err } = await authClient.emailOtp.requestPasswordReset({ email: value });
    setPending(false);
    if (err) return setError(t(authMessage(err.code, err.status)));
    setEmail(value);
    setCool(45);
    setStep("reset");
  }

  async function reset(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const otp = String(form.get("otp") ?? "").replace(/\D/g, "");
    const password = String(form.get("password") ?? "");
    if (otp.length !== 6) return setError(t("اكتب الرمز من 6 أرقام."));
    if (password.length < 8) return setError(t("كلمة المرور لازم تكون 8 أحرف على الأقل."));
    setPending(true);
    setError(null);
    const { error: err } = await authClient.emailOtp.resetPassword({ email, otp, password });
    setPending(false);
    if (err) return setError(t(authMessage(err.code, err.status)));
    setStep("done");
  }

  const errorBox = error && (
    <p role="alert" className="nova-shake border-s border-danger ps-3 text-sm text-danger">
      {error}
    </p>
  );

  if (step === "done")
    return (
      <div role="status" className="flex flex-col gap-3 text-center">
        <h2 className="text-xl font-light">{t("تم تغيير كلمة المرور")}</h2>
        <p className="text-[14px] font-light text-muted">{t("سجّل دخولك بكلمة المرور الجديدة.")}</p>
        <Link href="/sign-in" className="nova-cta mx-auto mt-3 h-11 px-8">
          {t("تسجيل الدخول")}
        </Link>
      </div>
    );

  if (step === "reset")
    return (
      <form onSubmit={reset} noValidate className="flex flex-col gap-5">
        <div>
          <h2 className="text-xl font-light">{t("اكتب الرمز وكلمة المرور الجديدة")}</h2>
          <p className="mt-2 text-[14px] font-light leading-relaxed text-muted">{t("إذا في حساب بـ{email}، بعتنا عليه رمز من 6 أرقام.", { email })}</p>
        </div>
        <input name="otp" inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={6} placeholder="••••••" aria-label={t("الرمز")} className={`${field} text-center text-xl tracking-[0.5em] tabular-nums`} />
        <input name="password" type="password" autoComplete="new-password" dir="ltr" minLength={8} placeholder={t("كلمة المرور الجديدة")} aria-label={t("كلمة المرور الجديدة")} className={field} />
        {errorBox}
        <button type="submit" disabled={pending} className="nova-cta h-12 w-full disabled:opacity-60 disabled:hover:translate-y-0">
          {pending ? t("لحظة…") : t("غيّر كلمة المرور")}
        </button>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-light text-muted">
          <button type="button" disabled={cool > 0} onClick={() => void send()} className="min-h-10 underline decoration-faint underline-offset-4 transition-colors hover:text-foreground disabled:no-underline disabled:opacity-60">
            {cool > 0 ? t("إعادة الإرسال بعد {n} ث", { n: cool }) : t("ما وصلك الرمز؟ ابعته مرة ثانية")}
          </button>
          <button type="button" onClick={() => setStep("email")} className="min-h-10 transition-colors hover:text-foreground">
            {t("غيّر البريد")}
          </button>
        </div>
      </form>
    );

  return (
    <form onSubmit={send} noValidate className="flex flex-col gap-5">
      <div className="group relative">
        <Mail className="pointer-events-none absolute start-4 top-1/2 size-[16px] -translate-y-1/2 text-faint transition-colors group-focus-within:text-accent" strokeWidth={1.5} aria-hidden />
        <input name="email" type="email" autoComplete="email" dir="ltr" defaultValue={email} placeholder={t("بريدك الإلكتروني")} aria-label={t("البريد الإلكتروني")} className={`${field} ps-11`} />
      </div>
      {errorBox}
      <button type="submit" disabled={pending} className="nova-cta h-12 w-full disabled:opacity-60 disabled:hover:translate-y-0">
        {pending ? t("لحظة…") : t("ابعت الرمز")}
      </button>
      <p className="text-sm text-faint">
        <Lock className="me-1.5 inline size-3.5 -translate-y-px" strokeWidth={1.5} aria-hidden />
        <Link href="/sign-in" className="inline-block py-2 text-muted underline decoration-faint underline-offset-4 transition-colors hover:text-foreground">
          {t("رجوع لتسجيل الدخول")}
        </Link>
      </p>
    </form>
  );
}
