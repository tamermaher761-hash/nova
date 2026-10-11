import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { UIMessage } from "ai";
import { rateLimit } from "@/server/rate-limit";
import { guard } from "@/server/security/shield";
import { AiNotConfiguredError, getChatModel, getProviderOptions } from "@/server/ai/model";
import { friendlyModelError } from "@/server/ai/agent";
import { GUEST_MAX_INPUT_CHARS, GUEST_MAX_MESSAGES, runGuestTurn } from "@/server/ai/guest";
import { getSettings } from "@/server/admin/settings";
import { guestCookie, readGuestUsed } from "@/server/guest/limit";

export const maxDuration = 90;

const Body = z.object({
  messages: z
    .array(
      z.object({
        id: z.string().max(80).optional(),
        role: z.enum(["user", "assistant"]),
        parts: z.array(z.object({ type: z.string(), text: z.string().max(8000).optional() })).max(6),
      }),
    )
    .min(1)
    .max(40),
});

const ipOf = (req: NextRequest) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";

/** GET → how many of the free messages this visitor has used. */
export async function GET(req: NextRequest) {
  const set = await getSettings();
  return NextResponse.json({ used: readGuestUsed(req.headers.get("cookie")), limit: set.guestMessages });
}

/** POST { messages } → a streamed plain-AI reply (no account, no tools), for the first few messages only. */
export async function POST(req: NextRequest) {
  const set = await getSettings();
  if (set.maintenance) return NextResponse.json({ error: "MAINTENANCE", message: set.maintenanceMessage }, { status: 503 });
  const used = readGuestUsed(req.headers.get("cookie"));
  const GUEST_MESSAGE_LIMIT = set.guestMessages;
  if (used >= GUEST_MESSAGE_LIMIT) return NextResponse.json({ error: "GUEST_LIMIT", used, limit: GUEST_MESSAGE_LIMIT }, { status: 403 });

  // Backstops against clearing the cookie: per address, and for all guests together (so a crowd can't drain the AI quota).
  const ip = ipOf(req);
  if (!rateLimit(`guest-ip:${ip}`, 16, 24 * 3600_000).ok || !rateLimit(`guest-min:${ip}`, 4, 60_000).ok || !rateLimit("guest-all", 400, 3600_000).ok)
    return NextResponse.json({ error: "GUEST_BUSY" }, { status: 429 });

  const shield = await guard(req, { name: "guest-day", limit: 16, windowMs: 24 * 3600_000 }); // the same limit, counted in the database (shared by every server instance)
  if (shield) return NextResponse.json({ error: shield.status === 403 ? "BLOCKED" : "GUEST_BUSY" }, { status: shield.status });

  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });

  // Text only, the last few messages, each capped.
  const messages: UIMessage[] = body.data.messages
    .slice(-GUEST_MAX_MESSAGES)
    .map((m, i) => ({ id: m.id ?? `m${i}`, role: m.role, parts: [{ type: "text" as const, text: m.parts.map((p) => (p.type === "text" ? (p.text ?? "") : "")).join("").trim().slice(0, GUEST_MAX_INPUT_CHARS) }] }))
    .filter((m) => m.parts[0].text);
  if (!messages.length || messages[messages.length - 1].role !== "user") return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });

  let model;
  try {
    model = getChatModel();
  } catch (e) {
    if (e instanceof AiNotConfiguredError) return NextResponse.json({ error: "AI_NOT_CONFIGURED" }, { status: 503 });
    throw e;
  }

  return runGuestTurn({
    messages,
    model,
    providerOptions: getProviderOptions(),
    headers: { "Set-Cookie": guestCookie(used + 1, req.nextUrl.protocol === "https:") },
    onError: friendlyModelError,
  });
}
