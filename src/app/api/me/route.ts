import { NextResponse } from "next/server";
import { withUser } from "@/server/http";
import { db } from "@/server/db/client";
import { isAdminEmail } from "@/server/billing/plans";

/** GET /api/me — who is signed in (name + email), for the profile menu. */
export const GET = withUser(async (ctx) => {
  const u = await db.user.findUnique({ where: { id: ctx.userId }, select: { name: true, email: true } });
  return NextResponse.json({ name: u?.name ?? "", email: u?.email ?? "", isAdmin: isAdminEmail(u?.email) });
});
