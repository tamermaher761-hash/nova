"use client";

import { useEffect } from "react";
import { reportClientError } from "@/components/site/error-reporter";
import { useT } from "@/lib/i18n/client";

/** A page that crashed while rendering: a calm screen, and the owner is told. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  useEffect(() => {
    reportClientError(error.message || "render error", error.stack, "boundary");
  }, [error]);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
      <h1 className="text-2xl font-light">{t("صار خطأ بهالصفحة")}</h1>
      <p className="text-[15px] font-light leading-relaxed text-muted">{t("ما انحفظ شي ضايع. جرّب كمان مرة، وإذا بضل بنكون عرفنا بالمشكلة.")}</p>
      <button type="button" onClick={reset} className="rounded-full border border-line-strong px-6 py-2.5 text-sm transition-colors hover:border-accent hover:text-accent">
        {t("جرّب كمان مرة")}
      </button>
    </main>
  );
}
