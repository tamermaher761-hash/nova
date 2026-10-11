import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/auth-form";
import { AuthShell } from "@/components/auth/auth-shell";
import { getT } from "@/lib/i18n/server";
import { ClearStaleSession } from "@/components/auth/clear-stale-session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("تسجيل الدخول") };
}

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const t = await getT();
  const expired = "expired" in (await searchParams);
  return (
    <AuthShell mode="sign-in" title={t("أهلاً من جديد.")} subtitle={t("سجّل دخولك وكمّل من وين وقفنا: مواعيدك ومهامك ومحادثاتك بانتظارك.")}>
      {expired && <ClearStaleSession />}
      <AuthForm mode="sign-in" />
    </AuthShell>
  );
}
