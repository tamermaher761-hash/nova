import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/server/http";
import { readImage } from "@/server/uploads/store";

type Ctx = RouteContext<"/api/uploads/[id]">;

/** GET /api/uploads/:id — a photo the signed-in user sent (404 for anyone else's). */
export const GET = withUser(async (ctx, _req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  const img = await readImage(ctx.userId, id);
  if (!img) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  return new Response(new Uint8Array(img.buf), { headers: { "Content-Type": img.mediaType, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" } });
});
