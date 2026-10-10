import type { Metadata } from "next";
import { SiteHeader } from "@/components/site/site-header";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("الحساب موقوف"), robots: { index: false } };
}

/** Where a suspended account lands: a calm explanation, and a way to sign out. */
export default async function SuspendedPage() {
  const t = await getT();
  return (
    <div className="nova-ambient flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
        <div className="nova-stagger flex flex-col items-center">
          <span className="nova-hero mb-10" aria-hidden>
            <span className="nova-mark size-9 opacity-60" />
          </span>
          <h1 className="text-3xl font-light tracking-tight md:text-5xl">{t("حسابك موقوف.")}</h1>
          <p className="mt-5 max-w-md text-[16px] font-light leading-relaxed text-muted">
            {t("أوقفنا الحساب مؤقتاً. إذا بتحس إنو صار خطأ، تواصل معنا وبنراجعه.")}
          </p>
          <div className="mt-10">
            <SignOutButton />
          </div>
        </div>
      </main>
    </div>
  );
}
