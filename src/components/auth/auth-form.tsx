"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Lock, Mail, User } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { SignInSchema, SignUpSchema } from "@/lib/validation/auth";
import { saveTimezone } from "@/server/actions/preferences";
import { useT } from "@/lib/i18n/client";

type Mode = "sign-in" | "sign-up";
type FieldErrors = Partial<Record<"name" | "email" | "password", string>>;

/** Maps Better Auth error codes to user-facing Arabic messages. */
function messageFor(code: string | undefined, status: number | undefined): string {
  if (status === 429) return "محاولات كثيرة. انتظر دقيقة وحاول مرة ثانية.";
  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "يوجد حساب بهذا البريد. سجّل الدخول بدلًا من ذلك.";
    case "PASSWORD_TOO_SHORT":
      return "كلمة المرور قصيرة جدًا.";
    default:
      return "صار خطأ غير متوقع. حاول مرة ثانية.";
  }
}

export function AuthForm({ mode }: { mode: Mode }) {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const isSignUp = mode === "sign-up";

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
    const { error: authError } = isSignUp
      ? await authClient.signUp.email(parsed.data as { name: string; email: string; password: string })
      : await authClient.signIn.email(parsed.data);

    if (authError) {
      setPending(false);
      setError(t(messageFor(authError.code, authError.status)));
      return;
    }

    if (isSignUp) {
      // Store the user's real timezone from the browser (e.g. "Asia/Amman").
      await saveTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone).catch(() => undefined);
    }
    router.replace("/chat");
    router.refresh();
  }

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
