import type { ReactNode } from "react";
import { getLocale } from "@/lib/i18n/server";
import { dirOf } from "@/lib/i18n/locales";
import { LocaleProvider } from "@/lib/i18n/client";

/** Reads the language once per request and gives it to every component (server ones via getT, client ones via useT). */
export async function LocaleShell({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  return (
    <LocaleProvider locale={locale}>
      <div lang={locale} dir={dirOf(locale)} className="contents">
        {children}
      </div>
    </LocaleProvider>
  );
}
