import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/server/http";
import { getConversation, proactiveMessagesSince } from "@/server/services/conversation.service";

/**
 * GET /api/conversations/:id/messages?since=<ISO> — proactive messages that
 * arrived since `since`. Returns `serverTime` to use as the next `since`
 * (server clock → no client clock skew).
 */
export const GET = withUser(async (ctx, req: NextRequest, { params }: RouteContext<"/api/conversations/[id]/messages">) => {
  const { id } = await params;
  await getConversation(ctx.userId, id); // ownership → 404 otherwise
  const serverTime = new Date();
  const raw = req.nextUrl.searchParams.get("since");
  const since = raw && !Number.isNaN(Date.parse(raw)) ? new Date(raw) : new Date(serverTime.getTime() - 60_000);
  return NextResponse.json({ messages: await proactiveMessagesSince(ctx.userId, id, since), serverTime: serverTime.toISOString() });
});
