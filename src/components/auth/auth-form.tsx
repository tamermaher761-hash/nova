"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Lock, Mail, User } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { SignInSchema, SignUpSchema } from "@/lib/validation/auth";
import { saveTimezone } from "@/server/actions/preferences";
import { useT } from "@/lib/i18n/client";
import { authMessage } from "./messages";
import { CodeStep } from "./code-step";

type Mode = "sign-in" | "sign-up";
type FieldErrors = Partial<Record<"name" | "email" | "password", string>>;
type Step = "form" | "verify" | "twofactor";

export function AuthForm({ mode }: { mode: Mode }) {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const isSignUp = mode === "sign-up";
  const [step, setStep] = useState<Step>("form");
  const [email, setEmail] = useState("");
  const [backup, setBackup] = useState(false); // two-factor: a backup code instead of the authenticator app

  const enter = async (signedUp: boolean) => {
    if (signedUp) await saveTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone).catch(() => undefined); // the browser's real timezone, e.g. "Asia/Amman"
    router.replace("/chat");
    router.refresh();
  };

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    const raw = Object.fromEntries(new FormData(e.currentTarget));
    const parsed = (isSignUp ? SignUpSchema : SignInSchema).safeParse(raw);
    if (!parsed.success) {
      const errs: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof FieldErrors;
        errs[key] ??= issue.message;
      }
      setFieldErrors(errs);
      return;
    }

    setPending(true);
    if (isSignUp) {
      const { data, error: authError } = await authClient.signUp.email(parsed.data as { name: string; email: string; password: string });
      setPending(false);
      if (authError) return setError(t(authMessage(authError.code, authError.status)));
      if (!data?.token) {
        // email verification is on: no session yet — a code was sent, enter it to finish
        setEmail(parsed.data.email);
        return setStep("verify");
      }
      return enter(true);
    }
    const { data, error: authError } = await authClient.signIn.email(parsed.data);
    setPending(false);
    if (authError) {
      if (authError.code === "EMAIL_NOT_VERIFIED") {
        setEmail(parsed.data.email); // the server sent a fresh code with that answer
        return setStep("verify");
      }
      return setError(t(authMessage(authError.code, authError.status)));
    }
    if ((data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) return setStep("twofactor");
    return enter(false);
  }

  if (step === "verify")
    return (
      <CodeStep
        title={t("أكّد بريدك")}
        hint={t("بعتنا رمز من 6 أرقام على {email}. اكتبه هون.", { email })}
        submitLabel={t("تأكيد")}
        onSubmit={async (otp) => {
          const { error: e } = await authClient.emailOtp.verifyEmail({ email, otp });
          if (e) return t(authMessage(e.code, e.status));
          await enter(isSignUp);
          return null;
        }}
        onResend={async () => {
          const { error: e } = await authClient.emailOtp.sendVerificationOtp({ email, type: "email-verification" });
          return e ? t(authMessage(e.code, e.status)) : null;
        }}
        onBack={() => setStep("form")}
        backLabel={t("غيّر البريد")}
      />
    );
  if (step === "twofactor")
    return (
      <CodeStep
        key={backup ? "backup" : "totp"}
        title={t("التحقق بخطوتين")}
        hint={backup ? t("اكتب واحد من رموز الاحتياط اللي حفظتها.") : t("افتح تطبيق المصادقة عندك واكتب الرمز اللي بيظهر لـ Oplex.")}
        length={backup ? 11 : 6}
        numeric={!backup}
        submitLabel={t("تأكيد")}
        onSubmit={async (code) => {
          const { error: e } = backup ? await authClient.twoFactor.verifyBackupCode({ code }) : await authClient.twoFactor.verifyTotp({ code, trustDevice: true });
          if (e) return t(authMessage(e.code, e.status));
          await enter(false);
          return null;
        }}
        onBack={() => setBackup((b) => !b)}
        backLabel={backup ? t("استخدم تطبيق المصادقة") : t("استخدم رمز احتياط")}
      />
    );

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {isSignUp && (
        <Field label={t("الاسم")} name="name" autoComplete="name" icon={User} error={fieldErrors.name ? t(fieldErrors.name) : undefined} />
      )}
      <Field label={t("البريد الإلكتروني")} name="email" type="email" autoComplete="email" dir="ltr" icon={Mail} error={fieldErrors.email ? t(fieldErrors.email) : undefined} />
      <Field
        label={t("كلمة المرور")}
        name="password"
        type="password"
        autoComplete={isSignUp ? "new-password" : "current-password"}
        dir="ltr"
        icon={Lock}
        reveal
        error={fieldErrors.password ? t(fieldErrors.password) : undefined}
      />

      {!isSignUp && (
        <Link href="/forgot-password" className="-mt-3 inline-block w-fit py-2 text-[13px] font-light text-muted underline decoration-faint underline-offset-4 transition-colors hover:text-foreground">
          {t("نسيت كلمة المرور؟")}
        </Link>
      )}

      {error && (
        <p role="alert" className="nova-shake border-s border-danger ps-3 text-sm text-danger">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="nova-cta mt-2 h-12 w-full disabled:opacity-60 disabled:hover:translate-y-0"
      >
        {pending ? t("لحظة…") : isSignUp ? t("إنشاء حساب") : t("تسجيل الدخول")}
      </button>

      <p className="text-sm text-faint">
        {isSignUp ? t("عندك حساب؟") : t("ما عندك حساب؟")}
        <Link href={isSignUp ? "/sign-in" : "/sign-up"} className="inline-block py-2 text-muted underline decoration-faint underline-offset-4 transition-colors hover:text-foreground">
          {isSignUp ? t("سجّل الدخول") : t("أنشئ حساب")}
        </Link>
      </p>
    </form>
  );
}

function Field({
  label,
  name,
  error,
  icon: Icon,
  reveal,
  type,
  ...props
}: { label: string; name: string; error?: string; icon?: typeof Mail; reveal?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  const t = useT();
  const id = `field-${name}`;
  const [shown, setShown] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[12.5px] font-light text-muted">
        {label}
      </label>
      <div className="group relative">
        {Icon && <Icon className="pointer-events-none absolute start-4 top-1/2 size-[16px] -translate-y-1/2 text-faint transition-colors duration-300 group-focus-within:text-accent" strokeWidth={1.5} aria-hidden />}
        <input
          id={id}
          name={name}
          type={reveal && shown ? "text" : type}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`h-12 w-full rounded-xl border border-line bg-background/40 text-[15px] font-light outline-none transition-[border-color,box-shadow] duration-300 focus:border-accent/50 focus:shadow-[0_0_0_4px_rgb(91_124_255/0.08)] aria-[invalid=true]:border-danger ${Icon ? "pr-11" : "pr-4"} ${reveal ? "pl-11" : "pl-4"}`}
          {...props}
        />
        {reveal && (
          <button type="button" onClick={() => setShown((v) => !v)} aria-label={shown ? t("إخفاء كلمة المرور") : t("إظهار كلمة المرور")} className="absolute end-1.5 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-faint transition-colors hover:text-foreground">
            {shown ? <EyeOff className="size-[16px]" strokeWidth={1.5} aria-hidden /> : <Eye className="size-[16px]" strokeWidth={1.5} aria-hidden />}
          </button>
        )}
      </div>
      {error && (
        <span id={`${id}-error`} className="nova-fade text-xs text-danger">
          {error}
        </span>
      )}
    </div>
  );
}
