import { withUser } from "@/server/http";
import { calendarIcs } from "@/server/calendar/feed";

/** GET /api/calendar/export — the signed-in user's calendar (last 90 days on, repeats and reminders included) as a .ics file. */
export const GET = withUser(async (ctx) => {
  return new Response(await calendarIcs(ctx.userId), { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="oplex-calendar.ics"', "Cache-Control": "no-store" } });
});
