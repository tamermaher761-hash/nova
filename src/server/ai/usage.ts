import "server-only";
import { logError } from "@/server/admin/errors";

/**
 * Token/cost observability — answers "how many tokens did THIS message cost?", not just the monthly total.
 * Every LLM request is recorded (chat steps and background learning alike) with counts only:
 * never message text, tool arguments or keys. Kept in a small in-memory ring (per process) and
 * logged as one `[usage]` line each; GET /api/usage serves the recent turns to the signed-in user.
 */

export type UsageKind = "vision" | "chat" | "chat_retry" | "memory_extraction" | "style_profile" | "summary_fold";

type SdkUsage = {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  inputTokenDetails?: { cacheReadTokens?: number; noCacheTokens?: number };
  outputTokenDetails?: { reasoningTokens?: number };
} | undefined;

export type UsageRecord = {
  at: string;
  userId: string;
  turnId: string;
  kind: UsageKind;
  model: string;
  /** Chat only: 1-based model step inside the turn (each tool round-trip is one more request). */
  step?: number;
  inputTokens: number;
  cachedTokens: number;
  uncachedTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  toolCalls: number;
  latencyMs: number;
};

const RING = 300;
const ring: UsageRecord[] = [];
/** Estimated token size of each prompt section per turn (see buildPrompt) — answers "what did this message carry?". */
const contexts = new Map<string, Record<string, number>>();

export function recordContextSizes(userId: string, turnId: string, sizes: Record<string, number>) {
  contexts.set(turnId, sizes);
  if (contexts.size > RING) contexts.delete(contexts.keys().next().value!);
  console.log(`[context] ${Object.entries(sizes).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(" · ")} (≈tokens) · turn ${turnId}`);
}

async function persist(r: UsageRecord) {
  try {
    const { db } = await import("@/server/db/client");
    await db.llmUsage.create({
      data: {
        userId: r.userId,
        turnId: r.turnId,
        kind: r.kind,
        model: r.model,
        step: r.step ?? null,
        inputTokens: r.inputTokens,
        cachedTokens: r.cachedTokens,
        uncachedTokens: r.uncachedTokens,
        outputTokens: r.outputTokens,
        reasoningTokens: r.reasoningTokens,
        totalTokens: r.totalTokens,
        toolCalls: r.toolCalls,
        latencyMs: r.latencyMs,
      },
    });
  } catch (e) {
    logError({ source: "SYSTEM", level: "WARN", message: `usage not saved: ${(e as Error)?.message ?? e}`, detail: { step: "usage" } });
  }
}

export const isMemoryExtraction = (r: Pick<UsageRecord, "kind">) => r.kind === "memory_extraction";

export function toCounts(u: SdkUsage) {
  const inputTokens = u?.inputTokens ?? 0;
  const cachedTokens = Math.min(inputTokens, u?.inputTokenDetails?.cacheReadTokens ?? 0);
  const outputTokens = u?.outputTokens ?? 0;
  return {
    inputTokens,
    cachedTokens,
    uncachedTokens: inputTokens - cachedTokens,
    outputTokens,
    reasoningTokens: u?.outputTokenDetails?.reasoningTokens ?? 0,
    totalTokens: u?.totalTokens ?? inputTokens + outputTokens,
  };
}

export function recordLlmCall(r: { userId: string; turnId: string; kind: UsageKind; model: string; usage: SdkUsage; toolCalls?: number; latencyMs: number; step?: number }) {
  const rec: UsageRecord = {
    at: new Date().toISOString(),
    userId: r.userId,
    turnId: r.turnId,
    kind: r.kind,
    model: r.model,
    ...(r.step ? { step: r.step } : {}),
    ...toCounts(r.usage),
    toolCalls: r.toolCalls ?? 0,
    latencyMs: Math.round(r.latencyMs),
  };
  ring.push(rec);
  if (ring.length > RING) ring.shift();
  void persist(rec); // best-effort: saving usage must never break (or slow) a chat
  console.log(
    `[usage] ${rec.kind}${rec.step ? `#${rec.step}` : ""} ${rec.model} · in ${rec.inputTokens} (cached ${rec.cachedTokens} / uncached ${rec.uncachedTokens}) · out ${rec.outputTokens} (reasoning ${rec.reasoningTokens}) · total ${rec.totalTokens} · tools ${rec.toolCalls} · ${rec.latencyMs}ms · turn ${rec.turnId}`,
  );
  return rec;
}

/** Sum of the requests that belong to one user message (chat steps + the background learning it triggered). */
export function summarizeTurns(records: UsageRecord[]) {
  const turns = new Map<string, UsageRecord[]>();
  for (const r of records) (turns.get(r.turnId) ?? turns.set(r.turnId, []).get(r.turnId)!).push(r);
  return [...turns.entries()].map(([turnId, rs]) => {
    const sum = (f: (r: UsageRecord) => number) => rs.reduce((n, r) => n + f(r), 0);
    const chat = rs.filter((r) => r.kind === "chat" || r.kind === "chat_retry");
    return {
      turnId,
      at: rs[0].at,
      chatRequests: chat.length,
      toolCalls: sum((r) => r.toolCalls),
      backgroundRequests: rs.length - chat.length,
      memoryExtraction: rs.some(isMemoryExtraction),
      inputTokens: sum((r) => r.inputTokens),
      cachedTokens: sum((r) => r.cachedTokens),
      uncachedTokens: sum((r) => r.uncachedTokens),
      outputTokens: sum((r) => r.outputTokens),
      totalTokens: sum((r) => r.totalTokens),
      chatTotalTokens: chat.reduce((n, r) => n + r.totalTokens, 0),
      context: contexts.get(turnId) ?? null,
      requests: rs.map((r) => ({ kind: r.kind, step: r.step, model: r.model, in: r.inputTokens, cached: r.cachedTokens, uncached: r.uncachedTokens, out: r.outputTokens, tools: r.toolCalls, ms: r.latencyMs })),
    };
  });
}

export function recentUsage(userId: string, limit = 30) {
  return summarizeTurns(ring.filter((r) => r.userId === userId)).slice(-limit).reverse();
}
