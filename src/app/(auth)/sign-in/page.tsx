import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthForm } from "@/components/auth/auth-form";
import { AuthShell } from "@/components/auth/auth-shell";
import { getT } from "@/lib/i18n/server";
import { ClearStaleSession } from "@/components/auth/clear-stale-session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("تسجيل الدخول") };
}

/** «Your session ended» (?expired): clears the stale cookie. Reading the URL is request data, so it waits inside Suspense. */
async function Stale({ searchParams }: { searchParams: PageProps<"/sign-in">["searchParams"] }) {
  return "expired" in (await searchParams) ? <ClearStaleSession /> : null;
}

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const t = await getT();
  return (
    <AuthShell mode="sign-in" title={t("أهلاً من جديد.")} subtitle={t("سجّل دخولك وكمّل من وين وقفنا: مواعيدك ومهامك ومحادثاتك بانتظارك.")}>
      <Suspense fallback={null}>
        <Stale searchParams={searchParams} />
      </Suspense>
      <AuthForm mode="sign-in" />
    </AuthShell>
  );
}
