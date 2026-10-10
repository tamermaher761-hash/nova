import { NextResponse, connection } from "next/server";
import { getSession } from "@/server/auth/session";
import { isAdminEmail } from "@/server/billing/plans";
import { getSettings } from "@/server/admin/settings";

/** GET /api/announcement → the line the owner wants everyone to see (or null), and whether chat is paused. Public. */
export async function GET() {
  await connection();
  const s = await getSettings();
  const session = s.maintenance ? await getSession().catch(() => null) : null;
  const bypass = isAdminEmail(session?.user.email); // an admin can keep using the app while it is paused for everyone else
  return NextResponse.json({ text: s.announcement || null, maintenance: s.maintenance ? { message: s.maintenanceMessage, until: s.maintenanceUntil || null, bypass } : null }, { headers: { "Cache-Control": "no-store" } });
}
