import { APICallError } from "ai";

/** How long the provider says to wait after a rate limit (ms), or null when this isn't a rate limit / no hint. */
export function rateLimitWaitMs(e: unknown): number | null {
  if (!APICallError.isInstance(e) || (e.statusCode !== 429 && e.statusCode !== 503)) return null;
  const header = e.responseHeaders?.["retry-after"];
  if (header && Number.isFinite(Number(header))) return Math.ceil(Number(header) * 1000);
  // Groq: "Please try again in 1m2.5s" / "in 7.66s" / "in 350ms"
  const m = /try again in (?:(\d+)m)?\s*(?:(\d+(?:\.\d+)?)s)?\s*(?:(\d+)ms)?/i.exec(`${e.message} ${e.responseBody ?? ""}`);
  if (m && (m[1] || m[2] || m[3])) return Math.ceil((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 1000 + Number(m[3] ?? 0));
  return 5_000;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
