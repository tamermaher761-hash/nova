import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/server/http";
import { env } from "@/lib/env";
import { pushEnabled, removeSubscription, saveSubscription } from "@/server/push/push";

const Sub = z.object({ endpoint: z.url().max(1000), keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }) });

/** GET → the public VAPID key (or 503 if push isn't configured). */
export const GET = withUser(async () => {
  if (!pushEnabled()) return NextResponse.json({ error: "PUSH_NOT_CONFIGURED" }, { status: 503 });
  return NextResponse.json({ publicKey: env.VAPID_PUBLIC_KEY });
});

/** POST {endpoint, keys} → remember this device. */
export const POST = withUser(async (ctx, req: NextRequest) => {
  const body = Sub.safeParse(await req.json());
  if (!body.success) return NextResponse.json({ error: "VALIDATION" }, { status: 400 });
  await saveSubscription(ctx.userId, body.data, req.headers.get("user-agent")?.slice(0, 300));
  return NextResponse.json({ ok: true });
});

/** DELETE {endpoint} → forget this device. */
export const DELETE = withUser(async (ctx, req: NextRequest) => {
  const body = z.object({ endpoint: z.string().max(1000) }).safeParse(await req.json());
  if (!body.success) return NextResponse.json({ error: "VALIDATION" }, { status: 400 });
  await removeSubscription(ctx.userId, body.data.endpoint);
  return NextResponse.json({ ok: true });
});
