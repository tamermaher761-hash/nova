import { NextResponse } from "next/server";
import { withUser } from "@/server/http";
import { db } from "@/server/db/client";

/** GET /api/assistant — the name the user gave their AI (the UI shows it instead of "Oplex"). */
export const GET = withUser(async (ctx) => {
  const p = await db.userPreference.findUnique({ where: { userId: ctx.userId }, select: { assistantName: true } });
  return NextResponse.json({ name: p?.assistantName ?? null });
});
