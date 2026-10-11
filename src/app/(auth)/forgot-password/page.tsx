import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("نسيت كلمة المرور") };
}

export default async function ForgotPasswordPage() {
  const t = await getT();
  return (
    <AuthShell mode="sign-in" title={t("نسيت كلمة المرور؟")} subtitle={t("اكتب بريدك وببعتلك رمز لتختار كلمة مرور جديدة.")}>
      <ForgotPasswordForm />
    </AuthShell>
  );
}
