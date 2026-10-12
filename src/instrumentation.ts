/**
 * Built-in scheduler for a single server (your laptop / one VPS):
 * every 30s it pings /api/cron/tick, which sends due follow-ups.
 * In serverless production set SCHEDULER=off and call the same endpoint from
 * an external cron instead. Nothing is lost on restart — the queue is the DB.
 */
/** Next calls this for every error it catches while handling a request (a page that threw while rendering, a route that crashed). */
export async function onRequestError(err: unknown, request: { path: string; method: string }, context: { routeType?: string }) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logError } = await import("@/server/admin/errors");
  const e = err as { message?: string; digest?: string };
  logError({ source: "SERVER", message: `${context.routeType ?? "request"} error: ${e?.message ?? String(err)}`, error: err, path: request.path.split("?")[0], detail: { method: request.method, digest: e?.digest } });
}

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.SCHEDULER === "off") return;
  const g = globalThis as { __novaTicker?: NodeJS.Timeout };
  if (g.__novaTicker) return; // dev hot-reload safety

  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.warn("[scheduler] CRON_SECRET is not set — proactive follow-ups are disabled.");
    return;
  }
  const base = process.env.BETTER_AUTH_URL ?? `http://localhost:${process.env.PORT ?? 3000}`;
  const tick = () =>
    fetch(`${base}/api/cron/tick`, { method: "POST", headers: { authorization: `Bearer ${secret}` } }).catch(() => {
      /* server still starting — next tick will retry */
    });
  g.__novaTicker = setInterval(tick, 30_000);
  setTimeout(tick, 5_000);
  console.log("[scheduler] proactive engine running (every 30s)");
}
