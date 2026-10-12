import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/server/http";
import { archiveConversation, renameConversation, setPinned } from "@/server/services/conversation.service";

type Ctx = RouteContext<"/api/conversations/[id]">;

/** PATCH /api/conversations/:id { title?, pinned? } — rename, and/or pin to the top of the list. */
export const PATCH = withUser(async (ctx, req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  const body = z.object({ title: z.string().min(1).max(120).optional(), pinned: z.boolean().optional() }).refine((b) => b.title !== undefined || b.pinned !== undefined).safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "VALIDATION" }, { status: 400 });
  if (body.data.pinned !== undefined) await setPinned(ctx.userId, id, body.data.pinned);
  return NextResponse.json({ ...(body.data.title ? { title: await renameConversation(ctx.userId, id, body.data.title) } : {}), ...(body.data.pinned !== undefined ? { pinned: body.data.pinned } : {}) });
});

/** DELETE /api/conversations/:id — archive (hidden from the list; the user's data policy is unchanged). A hidden chat is erased instead. */
export const DELETE = withUser(async (ctx, _req: NextRequest, { params }: Ctx) => {
  const { id } = await params;
  await archiveConversation(ctx.userId, id);
  return NextResponse.json({ ok: true });
});
