import "server-only";
import webpush from "web-push";
import { db } from "@/server/db/client";
import { env } from "@/lib/env";
import { logError } from "@/server/admin/errors";

export type PushPayload = { title: string; body: string; url?: string; tag?: string };

/** Swappable for tests (the real one always talks HTTPS to Google/Apple/Mozilla push services). */
export const transport = { send: (...a: Parameters<typeof webpush.sendNotification>) => webpush.sendNotification(...a) };

let configured: boolean | null = null;
/** Web Push is optional: without VAPID keys the app simply doesn't send phone notifications. */
export function pushEnabled() {
  if (configured === null) {
    configured = !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
    if (configured) webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY!, env.VAPID_PRIVATE_KEY!);
  }
  return configured;
}

export async function saveSubscription(userId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, userAgent?: string | null) {
  // An endpoint belongs to one browser; if it was another account's, it moves to this one.
  await db.pushSubscription.upsert({
    where: { endpoint: sub.endpoint },
    create: { userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: userAgent ?? null },
    update: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: userAgent ?? null },
  });
}

export async function removeSubscription(userId: string, endpoint: string) {
  await db.pushSubscription.deleteMany({ where: { userId, endpoint } });
}

/** Send to every device of the user. Dead subscriptions (404/410) are cleaned up. Never throws. */
export async function sendPush(userId: string, payload: PushPayload): Promise<{ sent: number; failed: number }> {
  if (!pushEnabled()) return { sent: 0, failed: 0 };
  const subs = await db.pushSubscription.findMany({ where: { userId } });
  let sent = 0;
  let failed = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await transport.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ ...payload, body: payload.body.slice(0, 400) }), {
          TTL: 60 * 60 * 6,
          urgency: "high",
        });
        sent++;
        await db.pushSubscription.update({ where: { id: s.id }, data: { lastUsedAt: new Date() } });
      } catch (e) {
        failed++;
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
        else logError({ source: "SYSTEM", message: `push send failed: ${code ?? (e as Error)?.message ?? e}`, error: e, detail: { step: "push" } });
      }
    }),
  );
  return { sent, failed };
}
