import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { guard, recordEvent } from "@/server/security/shield";
import { clientIp } from "@/server/security/ip";
import { MAX_IMAGE_BYTES, isBadImage, saveImage, uploadUrl } from "@/server/uploads/store";
import { logError } from "@/server/admin/errors";

/** POST /api/uploads (multipart, field "file") — one photo. Returns { id, url, mediaType }. The browser shrinks photos first. */
export const POST = withUser(async (ctx, req: NextRequest) => {
  const shield = await guard(req, { name: "upload-ip", limit: 120, windowMs: 60_000, userId: ctx.userId });
  if (shield) return shield;
  if (!rateLimit(`upload:${ctx.userId}`, 80, 60_000).ok) return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "VALIDATION" }, { status: 400 });
  if (file.size > MAX_IMAGE_BYTES) return NextResponse.json({ error: "TOO_LARGE" }, { status: 413 });
  try {
    const { id, mediaType } = await saveImage(ctx.userId, Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({ id, url: uploadUrl(id), mediaType });
  } catch (e) {
    if (!isBadImage(e)) {
      logError({ source: "STORAGE", message: `could not store a photo: ${(e as Error)?.message ?? e}`, error: e, userId: ctx.userId });
      return NextResponse.json({ error: "STORAGE_FAILED" }, { status: 500 }); // our problem, not the photo's
    }
    await recordEvent("upload_rejected", { ip: clientIp(req.headers), userId: ctx.userId, detail: `${file.type || "?"} ${file.size}B` });
    return NextResponse.json({ error: "NOT_AN_IMAGE" }, { status: 415 }); // only real JPEG / PNG / WebP
  }
});
