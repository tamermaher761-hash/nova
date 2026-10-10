import { NextResponse } from "next/server";
import { withUser } from "@/server/http";
import { inbox, markAllRead } from "@/server/services/notification.service";

/** GET /api/notifications — unread count + latest items (polled by the app). */
export const GET = withUser(async (ctx) => NextResponse.json(await inbox(ctx.userId)));

/** POST /api/notifications — mark all as read. */
export const POST = withUser(async (ctx) => {
  await markAllRead(ctx.userId);
  return NextResponse.json({ ok: true });
});
