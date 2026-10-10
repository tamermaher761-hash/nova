import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { ActorType, EntityType } from "@/generated/prisma/enums";

export type ActivityEntry = {
  userId: string;
  actor: ActorType;
  action: string; // "preferences.updated", "event.created", …
  entityType: EntityType;
  entityId: string;
  summary: string; // human readable, shown in the Activity timeline
  changes?: Record<string, { from: unknown; to: unknown }>;
};

/**
 * Append-only audit log. Always pass the SAME transaction client as the write
 * it describes, so the data change and its log entry commit (or fail) together.
 */
export async function logActivity(tx: Prisma.TransactionClient, entry: ActivityEntry) {
  await tx.activity.create({
    data: { ...entry, changes: entry.changes ? (entry.changes as Prisma.InputJsonValue) : undefined },
  });
}

/** Shallow diff of the keys present in `next`. */
export function diff<T extends Record<string, unknown>>(prev: T, next: Partial<T>) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(next) as (keyof T & string)[]) {
    if (prev[key] !== next[key]) changes[key] = { from: prev[key], to: next[key] };
  }
  return changes;
}
