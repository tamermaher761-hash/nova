import { NextResponse } from "next/server";
import { withUser } from "@/server/http";
import { markProIntroSeen } from "@/server/billing/credits";

/** POST — the person saw the «welcome to Pro» intro: it doesn't show again until a new Pro period begins. */
export const POST = withUser(async (ctx) => {
  await markProIntroSeen(ctx.userId);
  return NextResponse.json({ ok: true });
});
