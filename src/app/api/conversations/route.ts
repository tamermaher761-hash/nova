import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/server/http";
import { createConversation, searchConversations } from "@/server/services/conversation.service";

/** GET /api/conversations?q= — the chats list (with search). */
export const GET = withUser(async (ctx, req: NextRequest) => {
  const q = req.nextUrl.searchParams.get("q")?.slice(0, 100) ?? "";
  return NextResponse.json({ conversations: await searchConversations(ctx.userId, q) });
});

/** POST /api/conversations { incognito? } — a new chat (re-uses the latest one if it's still empty); incognito = a hidden chat. */
export const POST = withUser(async (ctx, req: NextRequest) => {
  const body = (await req.json().catch(() => null)) as { incognito?: unknown } | null;
  const c = await createConversation(ctx.userId, { incognito: body?.incognito === true });
  return NextResponse.json({ id: c.id });
});
