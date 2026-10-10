import "server-only";
import { db } from "@/server/db/client";

export async function inbox(userId: string, limit = 15) {
  const [unread, items] = await Promise.all([
    db.notification.count({ where: { userId, channel: "IN_APP", readAt: null } }),
    db.notification.findMany({
      where: { userId, channel: "IN_APP" },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: { id: true, title: true, body: true, url: true, createdAt: true, readAt: true },
    }),
  ]);
  return { unread, items: items.map((n) => ({ ...n, createdAt: n.createdAt.toISOString(), readAt: n.readAt?.toISOString() ?? null })) };
}

export async function markAllRead(userId: string) {
  await db.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date(), status: "READ" } });
}
