import "server-only";
import { DateTime } from "luxon";
import { db } from "@/server/db/client";

/** What Oplex's LLM calls cost in tokens — per message, per day, per month. Counts only (see ai/usage.ts). */
export type Totals = { messages: number; requests: number; input: number; cached: number; uncached: number; output: number; total: number; cachePct: number; avgPerMessage: number };
export type TurnRow = { turnId: string; at: string; requests: number; toolCalls: number; background: number; input: number; cached: number; uncached: number; output: number; total: number };
export type UsageOverview = { today: Totals; week: Totals; month: Totals; days: { date: string; total: number; messages: number }[]; turns: TurnRow[] };

type Row = { turnId: string; kind: string; inputTokens: number; cachedTokens: number; uncachedTokens: number; outputTokens: number; totalTokens: number; toolCalls: number; createdAt: Date };
const CHAT = new Set(["chat", "chat_retry"]);

export function totalsOf(rows: Row[]): Totals {
  const turns = new Set(rows.filter((r) => CHAT.has(r.kind)).map((r) => r.turnId));
  const sum = (f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0);
  const input = sum((r) => r.inputTokens);
  const cached = sum((r) => r.cachedTokens);
  const total = sum((r) => r.totalTokens);
  return {
    messages: turns.size,
    requests: rows.length,
    input,
    cached,
    uncached: sum((r) => r.uncachedTokens),
    output: sum((r) => r.outputTokens),
    total,
    cachePct: input ? Math.round((cached / input) * 100) : 0,
    avgPerMessage: turns.size ? Math.round(total / turns.size) : 0,
  };
}

export function turnsOf(rows: Row[], limit = 25): TurnRow[] {
  const by = new Map<string, Row[]>();
  for (const r of rows) (by.get(r.turnId) ?? by.set(r.turnId, []).get(r.turnId)!).push(r);
  return [...by.entries()]
    .filter(([, rs]) => rs.some((r) => CHAT.has(r.kind)))
    .map(([turnId, rs]) => {
      const t = totalsOf(rs);
      return {
        turnId,
        at: rs.reduce((a, r) => (r.createdAt < a ? r.createdAt : a), rs[0].createdAt).toISOString(),
        requests: rs.filter((r) => CHAT.has(r.kind)).length,
        toolCalls: rs.reduce((n, r) => n + r.toolCalls, 0),
        background: rs.filter((r) => !CHAT.has(r.kind)).length,
        input: t.input,
        cached: t.cached,
        uncached: t.uncached,
        output: t.output,
        total: t.total,
      };
    })
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
}

export async function usageOverview(userId: string, tz: string, now = new Date()): Promise<UsageOverview> {
  const local = DateTime.fromJSDate(now, { zone: tz });
  const since = DateTime.min(local.startOf("month"), local.minus({ days: 13 }).startOf("day"));
  const rows = await db.llmUsage.findMany({ where: { userId, createdAt: { gte: since.toJSDate() } }, orderBy: { createdAt: "asc" }, take: 20_000 });
  const from = (d: DateTime) => rows.filter((r) => r.createdAt >= d.toJSDate());
  const days = Array.from({ length: 14 }, (_, i) => local.minus({ days: 13 - i }).startOf("day")).map((d) => {
    const t = totalsOf(rows.filter((r) => DateTime.fromJSDate(r.createdAt, { zone: tz }).hasSame(d, "day")));
    return { date: d.toISODate()!, total: t.total, messages: t.messages };
  });
  return {
    today: totalsOf(from(local.startOf("day"))),
    week: totalsOf(from(local.minus({ days: 6 }).startOf("day"))),
    month: totalsOf(from(local.startOf("month"))),
    days,
    turns: turnsOf(rows),
  };
}
