import "server-only";
import { cookies, headers } from "next/headers";
import { LOCALE_COOKIE, pickLocale, type Locale } from "./locales";
import { makeT, type T } from "./translate";

/** The language of this request (reads cookies, so call it inside a <Suspense> boundary like any request data). */
export async function getLocale(): Promise<Locale> {
  const saved = (await cookies()).get(LOCALE_COOKIE)?.value;
  return pickLocale(saved, saved ? null : (await headers()).get("accept-language"));
}

export async function getT(): Promise<T> {
  return makeT(await getLocale());
}
