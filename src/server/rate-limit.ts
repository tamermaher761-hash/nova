import "server-only";

/**
 * Simple in-memory sliding-window limiter (single instance). Good enough for
 * one server; replace with a DB/Redis-backed one when running several.
 */
const buckets = new Map<string, number[]>();

export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfterMs: number } {
  const now = Date.now();
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) return { ok: false, retryAfterMs: windowMs - (now - hits[0]) };
  hits.push(now);
  buckets.set(key, hits);
  return { ok: true, retryAfterMs: 0 };
}
