import { withUser } from "@/server/http";
import { db } from "@/server/db/client";
import { buildIcs } from "@/server/services/ics";

/** GET /api/calendar/export — the signed-in user's events (last 30 days → next year) as a .ics file. */
export const GET = withUser(async (ctx) => {
  const now = new Date();
  const events = await db.event.findMany({
    where: { userId: ctx.userId, deletedAt: null, parentEventId: null, startAt: { gte: new Date(now.getTime() - 30 * 86_400_000), lte: new Date(now.getTime() + 366 * 86_400_000) } },
    orderBy: { startAt: "asc" },
    take: 2000,
  });
  const ics = buildIcs(events.map((e) => ({ id: e.id, title: e.title, startAt: e.startAt, endAt: e.endAt, allDay: e.allDay, location: e.location, description: e.description, rrule: e.rrule, status: e.status, timezone: e.timezone })), { name: "Oplex", now });
  return new Response(ics, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="nova-calendar.ics"', "Cache-Control": "no-store" } });
});
