export const LOCALES = ["ar", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "ar";
export const LOCALE_COOKIE = "nova_locale";

export const isLocale = (v: unknown): v is Locale => typeof v === "string" && (LOCALES as readonly string[]).includes(v);
export const dirOf = (l: Locale) => (l === "ar" ? "rtl" : "ltr");

/** Date/number formatting locale: Latin digits in both languages. */
export const formatLocale = (l: Locale) => (l === "ar" ? "ar-u-nu-latn" : "en-US");

/** The saved choice wins; otherwise the browser's first language (Arabic → Arabic, anything else → English); no hint → Arabic. */
export function pickLocale(cookie: string | null | undefined, acceptLanguage: string | null | undefined): Locale {
  if (isLocale(cookie)) return cookie;
  const first = acceptLanguage?.split(",")[0]?.trim().toLowerCase();
  if (!first) return DEFAULT_LOCALE;
  return first.startsWith("ar") ? "ar" : "en";
}
