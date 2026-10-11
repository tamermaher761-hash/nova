import { NextResponse } from "next/server";
import { withUser } from "@/server/http";
import { markProOutroSeen } from "@/server/billing/credits";

/** POST — the person saw the «your Pro has ended» goodbye: it doesn't show again until a new Pro period has come and gone. */
export const POST = withUser(async (ctx) => {
  await markProOutroSeen(ctx.userId);
  return NextResponse.json({ ok: true });
});
