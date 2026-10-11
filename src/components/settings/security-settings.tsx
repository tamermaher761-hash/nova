"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import QRCode from "qrcode";
import { Check, Copy, ShieldCheck } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { useT } from "@/lib/i18n/client";
import { authMessage } from "@/components/auth/messages";
import { Block, Panel, ghostButton, inputClass, primaryButton } from "./ui";

/** Change the password. Every other device is signed out when it changes. */
function ChangePassword() {
  const t = useT();
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const current = String(f.get("current") ?? "");
    const next = String(f.get("next") ?? "");
    const again = String(f.get("again") ?? "");
    if (next.length < 8) return setMsg({ ok: false, text: t("كلمة المرور لازم تكون 8 أحرف على الأقل.") });
    if (next !== again) return setMsg({ ok: false, text: t("كلمتا المرور الجديدتان مش متطابقتين.") });
    setPending(true);
    setMsg(null);
    const { error } = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true });
    setPending(false);
    if (error) return setMsg({ ok: false, text: t(authMessage(error.code, error.status)) });
    form.reset();
    setMsg({ ok: true, text: t("انغيّرت كلمة المرور. انسجّل خروج من باقي الأجهزة.") });
  }

  return (
    <Block title={t("تغيير كلمة المرور")} hint={t("بنسجّل خروج من باقي أجهزتك بعد التغيير.")}>
      <form onSubmit={submit} className="flex max-w-sm flex-col gap-3">
        <input name="current" type="password" autoComplete="current-password" dir="ltr" placeholder={t("كلمة المرور الحالية")} aria-label={t("كلمة المرور الحالية")} className={inputClass} />
        <input name="next" type="password" autoComplete="new-password" dir="ltr" placeholder={t("كلمة المرور الجديدة")} aria-label={t("كلمة المرور الجديدة")} className={inputClass} />
        <input name="again" type="password" autoComplete="new-password" dir="ltr" placeholder={t("أعد كتابة الجديدة")} aria-label={t("أعد كتابة الجديدة")} className={inputClass} />
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending} className={primaryButton}>
            {pending ? "…" : t("غيّر كلمة المرور")}
          </button>
          {msg && (
            <p role="status" className={`text-sm ${msg.ok ? "text-accent" : "text-danger"}`}>
              {msg.text}
            </p>
          )}
        </div>
      </form>
    </Block>
  );
}

type Setup = { qr: string; secret: string; codes: string[] };

/** The authenticator app: scan a QR code once, then every sign-in also asks for the 6-digit code of the app. Backup codes are for a lost phone. */
function TwoFactor({ enabled }: { enabled: boolean }) {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<null | "enable" | "disable" | "codes">(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [fresh, setFresh] = useState<string[] | null>(null); // new backup codes, shown once
  const [copied, setCopied] = useState(false);

  const fail = (e: { code?: string; status?: number } | null | undefined) => {
    setError(t(authMessage(e?.code, e?.status)));
    setPending(false);
  };

  async function withPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get("password") ?? "");
    if (!password) return;
    setPending(true);
    setError(null);
    if (asking === "enable") {
      const { data, error: err } = await authClient.twoFactor.enable({ password });
      if (err || !data || data.method !== "totp") return fail(err);
      const uri = data.totpURI;
      setSetup({ qr: await QRCode.toDataURL(uri, { margin: 1, width: 220, color: { dark: "#0b0b0e", light: "#ffffff" } }), secret: new URL(uri).searchParams.get("secret") ?? "", codes: data.backupCodes });
      setAsking(null);
    } else if (asking === "disable") {
      const { error: err } = await authClient.twoFactor.disable({ password });
      if (err) return fail(err);
      setAsking(null);
      router.refresh();
    } else if (asking === "codes") {
      const { data, error: err } = await authClient.twoFactor.generateBackupCodes({ password });
      if (err || !data) return fail(err);
      setFresh(data.backupCodes);
      setAsking(null);
    }
    setPending(false);
  }

  async function confirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\D/g, "");
    if (code.length !== 6) return;
    setPending(true);
    setError(null);
    const { error: err } = await authClient.twoFactor.verifyTotp({ code });
    if (err) return fail(err);
    setPending(false);
    setFresh(setup?.codes ?? null);
    setSetup(null);
    router.refresh();
  }

  const copy = async (codes: string[]) => {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the codes are on screen */
    }
  };

  const errorLine = error && (
    <p role="alert" className="text-sm text-danger">
      {error}
    </p>
  );

  return (
    <Block
      title={t("التحقق بخطوتين")}
      hint={enabled ? t("شغّال: كل تسجيل دخول بيطلب رمز من تطبيق المصادقة.") : t("أضف تطبيق مصادقة (Google Authenticator أو Microsoft Authenticator أو Authy…) عشان حسابك يضل آمن حتى لو انسرقت كلمة المرور.")}
    >
      {fresh && (
        <div className="mb-4 rounded-2xl border border-accent/30 bg-accent/[0.05] p-4">
          <p className="text-[14px]">{t("رموز الاحتياط")}</p>
          <p className="mt-1 text-[12.5px] font-light leading-relaxed text-muted">{t("احفظهم بمكان آمن. كل رمز بيشتغل مرة وحدة إذا ضاع تلفونك. ما رح نعرضهم مرة ثانية.")}</p>
          <ul dir="ltr" className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-[14px] tabular-nums">
            {fresh.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" onClick={() => void copy(fresh)} className={`${ghostButton} inline-flex items-center gap-2`}>
              {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? t("اننسخت") : t("انسخ الرموز")}
            </button>
            <button type="button" onClick={() => setFresh(null)} className={ghostButton}>
              {t("حفظتهم")}
            </button>
          </div>
        </div>
      )}

      {setup ? (
        <form onSubmit={confirm} className="flex max-w-sm flex-col gap-4">
          <p className="text-[13.5px] font-light leading-relaxed text-muted">{t("1. افتح تطبيق المصادقة وامسح الكود. 2. اكتب الرمز من 6 أرقام اللي بيطلع.")}</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.qr} alt={t("كود QR لتطبيق المصادقة")} width={220} height={220} className="size-[220px] rounded-2xl border border-line bg-white p-2" />
          {setup.secret && (
            <p className="text-[12.5px] font-light text-faint">
              {t("أو اكتب المفتاح يدوياً:")} <span dir="ltr" className="select-all break-all font-mono text-muted">{setup.secret}</span>
            </p>
          )}
          <input name="code" inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={6} placeholder="••••••" aria-label={t("الرمز")} className={`${inputClass} text-center text-xl tracking-[0.5em] tabular-nums`} />
          {errorLine}
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={pending} className={primaryButton}>
              {pending ? "…" : t("تأكيد وتفعيل")}
            </button>
            <button type="button" onClick={() => { setSetup(null); setError(null); }} className={ghostButton}>
              {t("إلغاء")}
            </button>
          </div>
        </form>
      ) : asking ? (
        <form onSubmit={withPassword} className="flex max-w-sm flex-col gap-3">
          <p className="text-[13.5px] font-light text-muted">{t("اكتب كلمة المرور للتأكيد.")}</p>
          <input name="password" type="password" autoComplete="current-password" dir="ltr" autoFocus placeholder={t("كلمة المرور")} aria-label={t("كلمة المرور")} className={inputClass} />
          {errorLine}
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={pending} className={primaryButton}>
              {pending ? "…" : t("متابعة")}
            </button>
            <button type="button" onClick={() => { setAsking(null); setError(null); }} className={ghostButton}>
              {t("إلغاء")}
            </button>
          </div>
        </form>
      ) : enabled ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-2 text-[13.5px] text-accent">
            <ShieldCheck className="size-4" strokeWidth={1.6} aria-hidden /> {t("مفعّل")}
          </span>
          <button type="button" onClick={() => setAsking("codes")} className={ghostButton}>
            {t("رموز احتياط جديدة")}
          </button>
          <button type="button" onClick={() => setAsking("disable")} className={ghostButton}>
            {t("إيقاف")}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setAsking("enable")} className={primaryButton}>
          {t("فعّل التحقق بخطوتين")}
        </button>
      )}
    </Block>
  );
}

/** The «Security» section of the settings page. */
export function SecuritySettings({ twoFactorEnabled }: { twoFactorEnabled: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <Panel className="divide-y divide-line overflow-hidden">
        <ChangePassword />
        <TwoFactor enabled={twoFactorEnabled} />
      </Panel>
    </div>
  );
}
