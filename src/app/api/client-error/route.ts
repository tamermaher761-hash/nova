import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard } from "@/server/security/shield";
import { logError } from "@/server/admin/errors";

const Body = z.object({ message: z.string().trim().min(1).max(400), stack: z.string().max(2500).optional(), path: z.string().max(200).optional(), kind: z.enum(["error", "rejection", "boundary"]).default("error") });

/** POST /api/client-error — an error that happened in someone's browser (a script error, a page that crashed). Anyone may send it; it is limited and only stored as text. */
export async function POST(req: NextRequest) {
  const shield = await guard(req, { name: "client-error", limit: 20, windowMs: 60_000 });
  if (shield) return shield;
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "VALIDATION" }, { status: 400 });
  const session = await import("@/server/auth/session").then((m) => m.getSession()).catch(() => null); // who it was, when signed in; never a reason to refuse the report
  const err = new Error(body.data.message);
  err.stack = body.data.stack ?? undefined;
  logError({ source: "CLIENT", message: body.data.message, error: err, path: body.data.path, userId: session?.user.id ?? null, detail: { kind: body.data.kind, ua: (req.headers.get("user-agent") ?? "").slice(0, 120) } });
  return NextResponse.json({ ok: true });
}
