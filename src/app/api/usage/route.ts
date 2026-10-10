import { NextResponse } from "next/server";
import { getUserContext } from "@/server/auth/context";
import { usageOverview } from "@/server/services/usage.service";

/** GET /api/usage — token totals (today / 7 days / month), the last 14 days, and the latest messages. Counts only. */
export async function GET() {
  const ctx = await getUserContext();
  if (!ctx) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  return NextResponse.json(await usageOverview(ctx.userId, ctx.timezone));
}
