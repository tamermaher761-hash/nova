import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, throttle, recordEvent } from "@/server/security/shield";
import { clientIp } from "@/server/security/ip";
import { getPreferences } from "@/server/services/preference.service";
import { importSms } from "@/server/services/expense.service";
import { readSmsWithModel, userForToken } from "@/server/expenses/ingest";

const Body = z.object({ text: z.string().trim().min(5).max(1500), receivedAt: z.string().max(40).optional() });

/**
 * POST /api/expenses/sms   Authorization: Bearer oplx_…   { "text": "<the bank message>" }  (or the message as plain text)
 * Called by the phone's automation, not by the browser: no cookie, a personal secret instead. Answers what it did with the message.
 */
export const maxDuration = 30;
export async function POST(req: NextRequest) {
  const shield = await guard(req, { name: "sms-ip", limit: 60, windowMs: 60_000 });
  if (shield) return shield;
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  const who = token ? await userForToken(token) : null;
  if (!who) {
    await recordEvent("login_failed", { ip: clientIp(req.headers), detail: "sms ingest: bad token" });
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  const hour = await throttle(`sms:${who.tokenKey}`, 120, 3600_000);
  const day = await throttle(`sms-day:${who.userId}`, 500, 24 * 3600_000);
  if (!hour.ok || !day.ok) return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });

  const raw = await req.text();
  if (raw.length > 6000) return NextResponse.json({ error: "TOO_LARGE" }, { status: 413 });
  let json: unknown = null;
  try {
    json = JSON.parse(raw);
  } catch {
    json = { text: raw }; // the message sent as plain text
  }
  const body = Body.safeParse(typeof json === "object" && json ? json : { text: raw });
  if (!body.success) return NextResponse.json({ error: "VALIDATION" }, { status: 400 });
  const received = body.data.receivedAt ? new Date(body.data.receivedAt) : undefined;

  const prefs = await getPreferences(who.userId);
  const ctx = { userId: who.userId, timezone: prefs.timezone, actor: "SYSTEM" as const };
  const r = await importSms(ctx, body.data.text, { receivedAt: received && !Number.isNaN(received.getTime()) ? received : undefined, fallback: readSmsWithModel });
  return NextResponse.json(r.status === "added" ? { status: "added", amount: r.expense.amount, currency: r.expense.currency, merchant: r.expense.merchant, category: r.expense.category } : r);
}
