import "server-only";
import { getSession, requireUser } from "./session";
import { db } from "@/server/db/client";
import { getLocale } from "@/lib/i18n/server";
import { getPreferences } from "@/server/services/preference.service";
import type { ServiceContext } from "@/server/services/context";

async function contextFor(user: { id: string; name: string }): Promise<ServiceContext & { name: string }> {
  const prefs = await getPreferences(user.id);
  return { userId: user.id, timezone: prefs.timezone, actor: "USER", name: user.name, locale: await getLocale() };
}

/** Pages & server actions: redirects to /sign-in when signed out. */
export async function requireUserContext() {
  return contextFor(await requireUser());
}

/** Route handlers: returns null when signed out (caller answers 401). */
export async function getUserContext(o: { allowSuspended?: boolean } = {}) {
  const session = await getSession();
  if (!session) return null;
  if (!o.allowSuspended && (await db.user.findUnique({ where: { id: session.user.id }, select: { suspendedAt: true } }))?.suspendedAt) return null; // an admin turned this account off
  return contextFor(session.user);
}
