import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { guard } from "@/server/security/shield";
import { createPaymentRequest } from "@/server/billing/credits";
import { CATALOG, isRequestKind } from "@/server/billing/plans";
import { readImage } from "@/server/uploads/store";

const Body = z.object({
  kind: z.string().refine(isRequestKind),
  reference: z.string().trim().min(3).max(80), // the invoice number from the payment site
  receiptId: z.string().regex(/^[a-f0-9]{24}$/), // the photo of the invoice, uploaded through /api/uploads
  note: z.string().max(300).optional(),
});

/** POST { kind, reference, receiptId } — «I paid»: the customer paid on the payment site and sends the invoice number and a photo of the invoice. The owner checks it and activates it from /admin. */
export const POST = withUser(async (ctx, req: NextRequest) => {
  const shield = await guard(req, { name: "pay-ip", limit: 20, windowMs: 3600_000, userId: ctx.userId });
  if (shield) return shield;
  if (!rateLimit(`pay:${ctx.userId}`, 10, 3600_000).ok) return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "VALIDATION" }, { status: 400 });
  const kind = b.data.kind as keyof typeof CATALOG;
  if (!(await readImage(ctx.userId, b.data.receiptId))) return NextResponse.json({ error: "RECEIPT_MISSING" }, { status: 400 }); // the photo must really be there
  const r = await createPaymentRequest(ctx.userId, kind, { reference: b.data.reference, receiptId: b.data.receiptId, note: b.data.note });
  if (!r.ok) return NextResponse.json({ error: r.reason }, { status: 409 });
  return NextResponse.json({
    id: r.id,
    label: CATALOG[kind].label,
    amountUsd: CATALOG[kind].amountUsd,
  });
});
