import "server-only";
import { z } from "zod";
import { db } from "@/server/db/client";
import type { MemoryCategory } from "@/generated/prisma/enums";
import { logActivity } from "@/server/activity/log";
import { NotFoundError, ValidationError } from "@/server/errors";
import { clock, type ServiceContext } from "./context";

/**
 * Long-term memory. Only things the user agreed to are stored (ACTIVE),
 * every item keeps WHY and WHEN it was saved, and the user can edit/delete
 * anything from the Memory page. Deleting is a hard delete (privacy).
 */
export const MEMORY_CATEGORIES = ["PREFERENCE", "ROUTINE", "FACT", "GOAL", "RELATIONSHIP", "EPISODE", "OTHER"] as const;

const MemoryInput = z.object({
  content: z.string().trim().min(3).max(300),
  category: z.enum(MEMORY_CATEGORIES).default("OTHER"),
  reason: z.string().trim().max(300).optional(),
  person: z.string().trim().max(60).nullish(), // who it is about
  happenedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(), // when it happened (a day)
});

export type MemoryDTO = { id: string; content: string; category: MemoryCategory; reason: string | null; person: string | null; happenedOn: string | null; createdAt: string; updatedAt: string };
const toDTO = (m: { id: string; content: string; category: MemoryCategory; reason: string | null; person: string | null; happenedAt: Date | null; createdAt: Date; updatedAt: Date }): MemoryDTO => ({
  id: m.id,
  content: m.content,
  category: m.category,
  reason: m.reason,
  person: m.person,
  happenedOn: m.happenedAt ? m.happenedAt.toISOString().slice(0, 10) : null, // stored at noon UTC: the same day everywhere
  createdAt: m.createdAt.toISOString(),
  updatedAt: m.updatedAt.toISOString(),
});

export async function listMemories(ctx: ServiceContext): Promise<MemoryDTO[]> {
  const rows = await db.memory.findMany({ where: { userId: ctx.userId, status: "ACTIVE" }, orderBy: { createdAt: "desc" }, take: 200 });
  return rows.map(toDTO);
}

export async function saveMemory(ctx: ServiceContext, input: unknown): Promise<MemoryDTO> {
  const p = MemoryInput.safeParse(input);
  if (!p.success) throw new ValidationError("Invalid memory", { content: "المعلومة قصيرة أو طويلة كثير" });
  const now = clock(ctx);
  const m = await db.$transaction(async (tx) => {
    // Same fact again → refresh instead of duplicating.
    const dup = await tx.memory.findFirst({ where: { userId: ctx.userId, status: "ACTIVE", content: p.data.content } });
    const saved = dup
      ? await tx.memory.update({ where: { id: dup.id }, data: { updatedAt: now } })
      : await tx.memory.create({
          data: {
            userId: ctx.userId,
            content: p.data.content,
            category: p.data.category,
            reason: p.data.reason ?? null,
            person: p.data.person || null,
            happenedAt: p.data.happenedOn ? new Date(`${p.data.happenedOn}T12:00:00Z`) : null,
            status: "ACTIVE",
            confirmedAt: now,
          },
        });
    await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action: "memory.saved", entityType: "MEMORY", entityId: saved.id, summary: "حفظت معلومة بالذاكرة" });
    return saved;
  });
  return toDTO(m);
}

export async function updateMemory(ctx: ServiceContext, id: string, content: string): Promise<MemoryDTO> {
  const c = content.trim();
  if (c.length < 3 || c.length > 300) throw new ValidationError("Invalid memory", { content: "المعلومة قصيرة أو طويلة كثير" });
  const r = await db.memory.updateMany({ where: { id, userId: ctx.userId, status: "ACTIVE" }, data: { content: c } });
  if (!r.count) throw new NotFoundError("Memory");
  return toDTO(await db.memory.findUniqueOrThrow({ where: { id } }));
}

export async function deleteMemory(ctx: ServiceContext, id: string): Promise<MemoryDTO> {
  return db.$transaction(async (tx) => {
    const m = await tx.memory.findFirst({ where: { id, userId: ctx.userId } });
    if (!m) throw new NotFoundError("Memory");
    await tx.memory.delete({ where: { id } });
    // The log keeps no content — the user asked to forget it.
    await logActivity(tx, { userId: ctx.userId, actor: ctx.actor, action: "memory.deleted", entityType: "MEMORY", entityId: id, summary: "حذفت معلومة من الذاكرة" });
    return toDTO(m);
  });
}
