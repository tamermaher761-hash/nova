import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/server/auth/session";
import { isAdminEmail } from "@/server/billing/plans";
import { db } from "@/server/db/client";
import { readImage } from "@/server/uploads/store";

/** GET /api/admin/receipt/:requestId — the invoice photo of a payment request. Admins only; anyone else gets a plain 404. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || !isAdminEmail(session.user.email)) return new NextResponse(null, { status: 404 });
  const { id } = await ctx.params;
  const r = await db.paymentRequest.findUnique({ where: { id }, select: { userId: true, receiptId: true } });
  const img = r?.receiptId ? await readImage(r.userId, r.receiptId) : null;
  if (!img) return new NextResponse(null, { status: 404 });
  return new NextResponse(new Uint8Array(img.buf), { headers: { "Content-Type": img.mediaType, "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" } });
}
