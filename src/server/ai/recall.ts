import "server-only";
import { DateTime } from "luxon";
import { db } from "@/server/db/client";
import { rankByRelevance } from "./memory-select";
import * as memory from "@/server/services/memory.service";
import type { ServiceContext } from "@/server/services/context";

/**
 * «Deeper memory»: one search across everything Oplex knows about the person's life, for questions like «شو حكالي أحمد الأسبوع الماضي؟»,
 * «متى آخر مرة رحت عند الدكتور؟», «شو صرفت عند سامح؟». It looks in what was said in chats, in what was remembered (including
 * moments with a person and a date), notes, tasks, events and spending — and returns them with dates, newest first.
 */
export type Recalled = {
  messages: { when: string; who: "user" | "oplex"; text: string }[];
  memories: { text: string; person: string | null; when: string | null }[];
  other: { type: "note" | "task" | "event" | "expense"; text: string; when: string }[];
};

const words = (q: string) => [...new Set(q.split(/[\s،,.؟?!]+/).filter((w) => w.length >= 2))].slice(0, 5);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

export async function recall(ctx: ServiceContext, o: { query: string; person?: string; from?: string; to?: string }): Promise<Recalled> {
  const zone = ctx.timezone;
  const ws = words(`${o.query} ${o.person ?? ""}`);
  const range = (o.from || o.to) && {
    ...(o.from ? { gte: DateTime.fromISO(o.from, { zone }).startOf("day").toJSDate() } : {}),
    ...(o.to ? { lte: DateTime.fromISO(o.to, { zone }).endOf("day").toJSDate() } : {}),
  };
  const any = (fields: string[]) => ({ OR: ws.flatMap((w) => fields.map((f) => ({ [f]: { contains: w, mode: "insensitive" as const } }))) });
  const local = (d: Date) => DateTime.fromJSDate(d, { zone }).toFormat("yyyy-MM-dd");

  // chats: every word first (precise); when nothing has all of them, any word
  const messageWhere = (mode: "all" | "any") => ({
    userId: ctx.userId,
    role: { in: ["USER", "ASSISTANT"] as ("USER" | "ASSISTANT")[] },
    conversation: { incognito: false }, // hidden chats are not part of what Oplex remembers
    ...(range ? { createdAt: range } : {}),
    ...(ws.length ? (mode === "all" ? { AND: ws.map((w) => ({ content: { contains: w, mode: "insensitive" as const } })) } : any(["content"])) : {}),
  });
  const pick = { role: true, content: true, createdAt: true } as const;
  let rows = await db.message.findMany({ where: messageWhere("all"), orderBy: { createdAt: "desc" }, take: 8, select: pick });
  if (!rows.length && ws.length > 1) rows = await db.message.findMany({ where: messageWhere("any"), orderBy: { createdAt: "desc" }, take: 8, select: pick });

  // memories: Arabic-aware ranking (family words, dialect spellings), then the person and the dates asked about
  const all = await memory.listMemories(ctx);
  const person = o.person?.trim().toLowerCase();
  const inRange = (m: memory.MemoryDTO) => {
    const d = m.happenedOn ?? m.createdAt.slice(0, 10);
    return (!o.from || d >= o.from) && (!o.to || d <= o.to);
  };
  const ranked = rankByRelevance(all, `${o.query} ${o.person ?? ""}`);
  const byPerson = person ? all.filter((m) => m.person?.toLowerCase().includes(person) || m.content.toLowerCase().includes(person)) : [];
  const mem = [...new Map([...ranked.filter((r) => r.score > 0).sort((a, b) => b.score - a.score).map((r) => r.item), ...byPerson].map((m) => [m.id, m])).values()]
    .filter(inRange)
    .sort((a, b) => (b.happenedOn ?? b.createdAt).localeCompare(a.happenedOn ?? a.createdAt))
    .slice(0, 8);

  const other: Recalled["other"] = [];
  if (ws.length) {
    const [notes, tasks, events, spends] = await Promise.all([
      db.note.findMany({ where: { userId: ctx.userId, deletedAt: null, ...(range ? { updatedAt: range } : {}), ...any(["title", "content"]) }, orderBy: { updatedAt: "desc" }, take: 4, select: { title: true, content: true, updatedAt: true } }),
      db.task.findMany({ where: { userId: ctx.userId, ...(range ? { createdAt: range } : {}), ...any(["title"]) }, orderBy: { createdAt: "desc" }, take: 4, select: { title: true, status: true, createdAt: true } }),
      db.event.findMany({ where: { userId: ctx.userId, ...(range ? { startAt: range } : {}), ...any(["title", "location"]) }, orderBy: { startAt: "desc" }, take: 4, select: { title: true, startAt: true } }),
      db.expense.findMany({ where: { userId: ctx.userId, ...(range ? { spentAt: range } : {}), ...any(["merchant", "note"]) }, orderBy: { spentAt: "desc" }, take: 4, select: { amount: true, currency: true, merchant: true, kind: true, spentAt: true } }),
    ]);
    other.push(
      ...notes.map((n) => ({ type: "note" as const, text: clip(n.title ? `${n.title}: ${n.content}` : n.content, 160), when: local(n.updatedAt) })),
      ...tasks.map((t) => ({ type: "task" as const, text: `${t.title} (${t.status})`, when: local(t.createdAt) })),
      ...events.map((e) => ({ type: "event" as const, text: e.title, when: local(e.startAt) })),
      ...spends.map((s) => ({ type: "expense" as const, text: `${s.kind === "INCOME" ? "+" : "-"}${Number(s.amount)} ${s.currency}${s.merchant ? ` ${s.merchant}` : ""}`, when: local(s.spentAt) })),
    );
  }
  return {
    messages: rows.map((m) => ({ when: DateTime.fromJSDate(m.createdAt, { zone }).toFormat("yyyy-MM-dd HH:mm"), who: m.role === "USER" ? ("user" as const) : ("oplex" as const), text: clip(m.content, 300) })),
    memories: mem.map((m) => ({ text: m.content, person: m.person, when: m.happenedOn })),
    other: other.sort((a, b) => b.when.localeCompare(a.when)).slice(0, 10),
  };
}
