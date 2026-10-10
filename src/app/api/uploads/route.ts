import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { MAX_IMAGE_BYTES, saveImage, uploadUrl } from "@/server/uploads/store";

/** POST /api/uploads (multipart, field "file") — one photo. Returns { id, url, mediaType }. The browser shrinks photos first. */
export const POST = withUser(async (ctx, req: NextRequest) => {
  if (!rateLimit(`upload:${ctx.userId}`, 80, 60_000).ok) return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "VALIDATION" }, { status: 400 });
  if (file.size > MAX_IMAGE_BYTES) return NextResponse.json({ error: "TOO_LARGE" }, { status: 413 });
  try {
    const { id, mediaType } = await saveImage(ctx.userId, Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({ id, url: uploadUrl(id), mediaType });
  } catch {
    return NextResponse.json({ error: "NOT_AN_IMAGE" }, { status: 415 }); // only real JPEG / PNG / WebP
  }
});
