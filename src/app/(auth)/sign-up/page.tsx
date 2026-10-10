import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/auth-form";
import { AuthShell } from "@/components/auth/auth-shell";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("إنشاء حساب") };
}

export default async function SignUpPage() {
  const t = await getT();
  return (
    <AuthShell mode="sign-up" title={t("خلّينا نبلّش.")} subtitle={t("حساب مجاني بدقيقة: بتفتح المواعيد والمهام والتذكيرات والذاكرة ومحادثات محفوظة.")}>
      <AuthForm mode="sign-up" />
    </AuthShell>
  );
}
