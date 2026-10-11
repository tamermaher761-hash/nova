import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/server/db/client";
import { auth } from "./auth";

/**
 * Data Access Layer for identity. EVERY page, server action and route handler
 * that touches user data calls `requireUser()` — the proxy's cookie check is
 * only an optimistic redirect, never a security boundary.
 *
 * Note: reads request headers → call it inside a <Suspense> boundary
 * (Cache Components) or inside a server action / route handler.
 */
export async function getSession() {
  return auth.api.getSession({ headers: await headers() });
}

export type CurrentUser = { id: string; name: string; email: string };

export async function requireUser(): Promise<CurrentUser> {
  const session = await getSession();
  if (!session) redirect("/sign-in?expired=1"); // the page there clears a stale cookie, so the proxy doesn't send them straight back
  const { id, name, email } = session.user;
  const account = await db.user.findUnique({ where: { id }, select: { suspendedAt: true } });
  if (account?.suspendedAt) redirect("/suspended"); // an admin turned this account off
  return { id, name, email };
}
