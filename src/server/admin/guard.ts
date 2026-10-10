import "server-only";
import { notFound } from "next/navigation";
import { requireUser } from "@/server/auth/session";
import { isAdminEmail } from "@/server/billing/plans";

/** For admin pages: the page doesn't exist for anyone who isn't an admin. */
export async function requireAdminPage() {
  const user = await requireUser();
  if (!isAdminEmail(user.email)) notFound();
  return user;
}
