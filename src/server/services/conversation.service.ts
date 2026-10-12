import "server-only";
import type { UIMessage } from "ai";
import { db } from "@/server/db/client";
import type { Prisma } from "@/generated/prisma/client";
import type { MessageRole } from "@/generated/prisma/enums";
import { NotFoundError } from "@/server/errors";

/**
 * Users can have many chats. The most recently active one is the "main"
 * conversation: /chat opens it and proactive follow-ups are posted there.
 * Only the recent window of a chat is sent to the model.
 */
export async function getMainConversation(userId: string) {
  const existing = await db.conversation.findFirst({
    where: { userId, archivedAt: null, incognito: false },
    orderBy: { updatedAt: "desc" },
  });
  return existing ?? db.conversation.create({ data: { userId } });
}

const ROLE_TO_DB: Record<UIMessage["role"], MessageRole> = { user: "USER", assistant: "ASSISTANT", system: "SYSTEM" };
const ROLE_FROM_DB: Record<MessageRole, UIMessage["role"]> = { USER: "user", ASSISTANT: "assistant", SYSTEM: "assistant", TOOL: "assistant" };

export async function loadMessages(userId: string, conversationId: string, limit = 40, after?: Date | null): Promise<UIMessage[]> {
  const rows = await db.message.findMany({
    where: { userId, conversationId, ...(after ? { createdAt: { gt: after } } : {}) },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return rows.reverse().map((m) => ({
    id: m.id,
    role: ROLE_FROM_DB[m.role],
    parts: (m.parts as UIMessage["parts"] | null) ?? [{ type: "text", text: m.content }],
    metadata: { at: m.createdAt.toISOString() }, // shown in the chat (time next to the name, day separators)
  }));
}

function plainText(msg: UIMessage) {
  return msg.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("\n");
}

/** Insert-or-update by UI message id (the assistant message grows while streaming). */
export async function saveMessages(userId: string, conversationId: string, messages: UIMessage[], model?: string) {
  if (messages.length === 0) return;
  await db.$transaction([
    ...messages.map((m) =>
      db.message.upsert({
        where: { id: m.id },
        create: {
          id: m.id,
          userId,
          conversationId,
          role: ROLE_TO_DB[m.role],
          content: plainText(m),
          parts: m.parts as unknown as Prisma.InputJsonValue,
          model,
        },
        update: { content: plainText(m), parts: m.parts as unknown as Prisma.InputJsonValue },
      }),
    ),
    db.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } }),
  ]);
}

export async function listConversations(userId: string) {
  const rows = await db.conversation.findMany({
    where: { userId, archivedAt: null, incognito: false },
    orderBy: { updatedAt: "desc" },
    take: 50,
    select: { id: true, title: true, updatedAt: true, _count: { select: { messages: true } } },
  });
  return rows.map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt.toISOString(), empty: c._count.messages === 0 }));
}

/** Owned conversation or NotFound (never reveals other users' ids). */
export async function getConversation(userId: string, id: string) {
  const c = await db.conversation.findFirst({ where: { id, userId, archivedAt: null } });
  if (!c) throw new NotFoundError("Conversation");
  if (c.incognito && Date.now() - c.updatedAt.getTime() > INCOGNITO_TTL_MS) {
    await db.conversation.deleteMany({ where: { id, userId } }); // a hidden chat that sat idle is gone, even if nobody swept it yet
    throw new NotFoundError("Conversation");
  }
  return c;
}

/** A hidden chat is deleted for good after this long without a message. */
export const INCOGNITO_TTL_MS = 2 * 3600_000;

/** Delete every hidden chat (and, with it, its messages) that has been idle too long. Called by the scheduler and when a new one starts. */
export async function purgeStaleIncognito(now = new Date(), userId?: string): Promise<number> {
  const r = await db.conversation.deleteMany({ where: { incognito: true, updatedAt: { lt: new Date(now.getTime() - INCOGNITO_TTL_MS) }, ...(userId ? { userId } : {}) } });
  return r.count;
}

/** New chat — reuses the latest one if it's still empty (no piles of blank chats). */
export async function createConversation(userId: string, o: { incognito?: boolean } = {}) {
  if (o.incognito) {
    await purgeStaleIncognito(new Date(), userId);
    const empty = await db.conversation.findFirst({ where: { userId, incognito: true, messages: { none: {} } } });
    return empty ?? db.conversation.create({ data: { userId, incognito: true } });
  }
  const latest = await db.conversation.findFirst({
    where: { userId, archivedAt: null, incognito: false },
    orderBy: { updatedAt: "desc" },
    include: { _count: { select: { messages: true } } },
  });
  if (latest && latest._count.messages === 0) return latest;
  return db.conversation.create({ data: { userId } });
}

/** Titles a chat from its first user message (cheap, no LLM call). */
export async function ensureTitle(userId: string, conversationId: string, firstText: string) {
  const title = firstText.replace(/\s+/g, " ").trim().slice(0, 48);
  await db.conversation.updateMany({ where: { id: conversationId, userId, title: null }, data: { title: title || "محادثة" } });
}

export async function archiveConversation(userId: string, id: string) {
  const hidden = await db.conversation.deleteMany({ where: { id, userId, incognito: true } }); // a hidden chat is not archived: it is erased
  if (hidden.count) return;
  const r = await db.conversation.updateMany({ where: { id, userId, archivedAt: null }, data: { archivedAt: new Date() } });
  if (!r.count) throw new NotFoundError("Conversation");
}

/**
 * Proactive (SYSTEM) messages created since `since` — lets an open chat pick up
 * follow-ups without re-fetching (or duplicating) the whole history.
 */
export async function proactiveMessagesSince(userId: string, conversationId: string, since: Date): Promise<UIMessage[]> {
  const rows = await db.message.findMany({
    where: { userId, conversationId, role: "SYSTEM", createdAt: { gt: since } },
    orderBy: { createdAt: "asc" },
    take: 20,
  });
  return rows.map((m) => ({ id: m.id, role: "assistant" as const, parts: (m.parts as UIMessage["parts"] | null) ?? [{ type: "text", text: m.content }], metadata: { at: m.createdAt.toISOString() } }));
}

/** One chat per user: "clear" archives every open conversation and starts a new empty one. */
export async function clearChat(userId: string) {
  await db.conversation.updateMany({ where: { userId, archivedAt: null }, data: { archivedAt: new Date() } });
  return db.conversation.create({ data: { userId } });
}

/** Rename a chat (the sidebar's pencil). Owner-only. */
export async function renameConversation(userId: string, id: string, title: string) {
  const clean = title.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!clean) throw new NotFoundError("Conversation");
  const r = await db.conversation.updateMany({ where: { id, userId, archivedAt: null }, data: { title: clean } });
  if (!r.count) throw new NotFoundError("Conversation");
  return clean;
}

/** Pin a chat to the top of the list (or let it go). Owner-only. */
export async function setPinned(userId: string, id: string, pinned: boolean) {
  const c = await db.conversation.findFirst({ where: { id, userId, archivedAt: null }, select: { updatedAt: true } });
  if (!c) throw new NotFoundError("Conversation");
  // Pinning is not activity: keep the chat's own time, or unpinning would throw it to the top of «اليوم».
  await db.conversation.update({ where: { id }, data: { pinnedAt: pinned ? new Date() : null, updatedAt: c.updatedAt } });
}

export type ChatListItem = { id: string; title: string | null; updatedAt: string; snippet?: string; pinned?: boolean };

/**
 * The chats list for the sidebar. With `q`: chats whose title OR any message contains the words (the matching line is
 * returned as a snippet) — plain SQL LIKE, no LLM, no tokens.
 */
export async function searchConversations(userId: string, q?: string, limit = 40): Promise<ChatListItem[]> {
  const words = (q ?? "").split(/\s+/).filter((w) => w.length >= 2).slice(0, 4);
  if (!words.length) {
    const sel = { id: true, title: true, updatedAt: true, pinnedAt: true } as const;
    const [pinned, recent] = await Promise.all([
      db.conversation.findMany({ where: { userId, archivedAt: null, incognito: false, pinnedAt: { not: null } }, orderBy: { pinnedAt: "desc" }, take: 20, select: sel }),
      db.conversation.findMany({ where: { userId, archivedAt: null, incognito: false, pinnedAt: null, messages: { some: {} } }, orderBy: { updatedAt: "desc" }, take: limit, select: sel }),
    ]);
    return [...pinned, ...recent].map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt.toISOString(), ...(c.pinnedAt ? { pinned: true } : {}) }));
  }
  const byTitle = await db.conversation.findMany({
    where: { userId, archivedAt: null, incognito: false, AND: words.map((w) => ({ title: { contains: w, mode: "insensitive" } })) },
    orderBy: { updatedAt: "desc" },
    take: limit,
    select: { id: true, title: true, updatedAt: true, pinnedAt: true },
  });
  const hits = await db.message.findMany({
    where: { userId, role: { in: ["USER", "ASSISTANT"] }, conversation: { archivedAt: null, incognito: false }, AND: words.map((w) => ({ content: { contains: w, mode: "insensitive" } })) },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { conversationId: true, content: true, conversation: { select: { id: true, title: true, updatedAt: true, pinnedAt: true } } },
  });
  const out = new Map<string, ChatListItem>(byTitle.map((c) => [c.id, { id: c.id, title: c.title, updatedAt: c.updatedAt.toISOString(), ...(c.pinnedAt ? { pinned: true } : {}) }]));
  for (const h of hits) {
    if (out.has(h.conversationId)) {
      const cur = out.get(h.conversationId)!;
      if (!cur.snippet) cur.snippet = snippetAround(h.content, words[0]);
      continue;
    }
    if (out.size >= limit) break;
    out.set(h.conversationId, { id: h.conversation.id, title: h.conversation.title, updatedAt: h.conversation.updatedAt.toISOString(), snippet: snippetAround(h.content, words[0]), ...(h.conversation.pinnedAt ? { pinned: true } : {}) });
  }
  return [...out.values()].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt.localeCompare(a.updatedAt));
}

function snippetAround(text: string, word: string) {
  const flat = text.replace(/\s+/g, " ");
  const i = Math.max(0, flat.indexOf(word));
  return (i > 24 ? "…" : "") + flat.slice(Math.max(0, i - 24), i + 70) + (flat.length > i + 70 ? "…" : "");
}
