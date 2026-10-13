import { NextResponse, type NextRequest } from "next/server";
import { guard, throttle } from "@/server/security/shield";
import { userForToken } from "@/server/expenses/ingest";
import { calendarIcs } from "@/server/calendar/feed";

type Ctx = RouteContext<"/api/calendar/feed/[token]">;

/**
 * GET /api/calendar/feed/oplc_….ics — the calendar as a live feed. Google / Apple / Outlook subscribe to this address and keep
 * the events (repeats, reminders) up to date by themselves. The address holds a secret: whoever has it can read the calendar, so it
 * can be revoked from the calendar page. No cookie: the calendar apps cannot send one.
 */
export async function GET(req: NextRequest, { params }: Ctx) {
  const shield = await guard(req, { name: "feed-ip", limit: 60, windowMs: 60_000 });
  if (shield) return shield;
  const { token } = await params;
  const who = await userForToken(token.replace(/\.ics$/i, ""), "calendar");
  if (!who) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  if (!(await throttle(`feed:${who.tokenKey}`, 120, 3600_000)).ok) return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  return new Response(await calendarIcs(who.userId), { headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=300", "Content-Disposition": 'inline; filename="oplex.ics"' } });
}
