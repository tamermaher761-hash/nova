import { NextResponse } from "next/server";
import { withUser } from "@/server/http";
import { db } from "@/server/db/client";
import { billingStatus } from "@/server/billing/credits";
import { env } from "@/lib/env";
import { CATALOG, type RequestKind } from "@/server/billing/plans";

/** GET /api/billing/status — plan, today's allowance, bought credits, and the person's open «I paid» requests. */
export const GET = withUser(async (ctx) => {
  const status = await billingStatus(ctx.userId, ctx.timezone);
  const requests = await db.paymentRequest.findMany({ where: { userId: ctx.userId }, orderBy: { createdAt: "desc" }, take: 5 });
  return NextResponse.json({
    status,
    pay: { url: env.PAYMENT_URL ?? null, instructions: env.PAYMENT_INSTRUCTIONS ?? null, contact: env.PAYMENT_CONTACT ?? null },
    requests: requests.map((r) => ({ id: r.id, kind: r.kind, credits: CATALOG[r.kind as RequestKind]?.credits ?? 0, label: CATALOG[r.kind as RequestKind]?.label ?? r.kind, amountUsd: r.amountUsd, status: r.status, createdAt: r.createdAt.toISOString() })),
  });
});
