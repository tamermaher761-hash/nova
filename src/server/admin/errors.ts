import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db/client";

/**
 * The error log the owner reads in /admin/errors: what went wrong on the site and with the AI, grouped (the same problem is ONE row
 * with a counter and the last time it happened), with enough context to act on it — never secrets, never message content.
 * Writing it can never break the request that failed: it is fire-and-forget and swallows its own errors.
 */
export type ErrorSource = "SERVER" | "AI" | "CLIENT" | "EMAIL" | "STORAGE" | "SYSTEM";
export const ERROR_SOURCES: ErrorSource[] = ["SERVER", "AI", "CLIENT", "EMAIL", "STORAGE", "SYSTEM"];
export type ErrorLevel = "ERROR" | "WARN";

const MAX_MESSAGE = 500;
const MAX_STACK = 2500;
const MAX_DETAIL = 1500;
export const KEEP_DAYS = 30;
export const KEEP_RESOLVED_DAYS = 7;

/** Takes out what must never be stored: keys and tokens, database addresses with passwords, e-mail addresses. */
export function redact(text: string): string {
  return text
    .replace(/(Bearer\s+)[\w.~+/=-]+/gi, "$1<token>")
    .replace(/\b(?:sk|gsk|pk|rk|oplx|sbp|eyJ)[A-Za-z0-9_-]{12,}/g, "<key>")
    .replace(/\b[a-z]+:\/\/[^\s/@:]+:[^\s/@]+@/gi, "<db-url>@")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "<email>");
}

/** Same problem → same fingerprint: numbers and long ids are blanked so «took 31s» and «took 45s» are one row. */
export function fingerprintOf(source: string, level: string, message: string): string {
  const norm = message
    .toLowerCase()
    .replace(/\b[0-9a-f]{8,}\b/g, "#")
    .replace(/\d+(\.\d+)?/g, "#")
    .replace(/\s+/g, " ")
    .slice(0, 160);
  return createHash("sha1").update(`${source}|${level}|${norm}`).digest("hex").slice(0, 24);
}

const pendingCount = new Map<string, number>(); // writes skipped for a very noisy error, added to the next one
const lastWrite = new Map<string, number>();

export type LogErrorInput = {
  source: ErrorSource;
  level?: ErrorLevel;
  message: string;
  error?: unknown;
  /** The page / API route it happened on. */
  path?: string | null;
  userId?: string | null;
  /** Small facts that help (model, status code, step). Never message text or personal data. */
  detail?: Record<string, unknown>;
};

export function logError(o: LogErrorInput): void {
  const level = o.level ?? "ERROR";
  const err = o.error instanceof Error ? o.error : o.error !== undefined ? new Error(String(o.error)) : null;
  const message = redact(o.message || err?.message || "unknown").slice(0, MAX_MESSAGE);
  console[level === "WARN" ? "warn" : "error"](`[${o.source.toLowerCase()}] ${message}`, ...(err && level === "ERROR" ? [err] : []));
  if (process.env.ERROR_LOG === "off") return;
  const fp = fingerprintOf(o.source, level, message);
  const now = Date.now();
  const skipped = pendingCount.get(fp) ?? 0;
  if (now - (lastWrite.get(fp) ?? 0) < 2000) {
    pendingCount.set(fp, skipped + 1); // a flood of the same error: one write every 2 seconds is plenty
    return;
  }
  lastWrite.set(fp, now);
  pendingCount.delete(fp);
  const stack = err?.stack ? redact(err.stack).slice(0, MAX_STACK) : null;
  let detailJson: Prisma.InputJsonValue | undefined;
  if (o.detail) {
    try {
      const raw = redact(JSON.stringify(o.detail));
      detailJson = raw.length <= MAX_DETAIL ? (JSON.parse(raw) as Prisma.InputJsonValue) : { truncated: true };
    } catch {
      detailJson = undefined;
    }
  }
  const path = o.path ? o.path.slice(0, 200) : null;
  void db.errorLog
    .upsert({
      where: { fingerprint: fp },
      create: { fingerprint: fp, source: o.source, level, message, stack, path, userId: o.userId ?? null, detail: detailJson },
      update: { count: { increment: 1 + skipped }, lastAt: new Date(), resolvedAt: null, ...(stack ? { stack } : {}), ...(path ? { path } : {}), ...(o.userId ? { userId: o.userId } : {}), ...(detailJson ? { detail: detailJson } : {}), level },
    })
    .catch(() => undefined); // the log must never be the reason something else fails
}

export type ErrorRow = {
  id: string;
  source: string;
  level: string;
  message: string;
  stack: string | null;
  path: string | null;
  userId: string | null;
  detail: unknown;
  count: number;
  firstAt: string;
  lastAt: string;
  resolved: boolean;
};

export type ErrorQuery = { source?: string; show?: "open" | "all"; q?: string; limit?: number };

export async function listErrors(q: ErrorQuery = {}): Promise<ErrorRow[]> {
  const words = (q.q ?? "").split(/\s+/).filter((w) => w.length >= 2).slice(0, 4);
  const rows = await db.errorLog.findMany({
    where: {
      ...(q.source && ERROR_SOURCES.includes(q.source as ErrorSource) ? { source: q.source } : {}),
      ...(q.show === "all" ? {} : { resolvedAt: null }),
      ...(words.length ? { AND: words.map((w) => ({ OR: [{ message: { contains: w, mode: "insensitive" as const } }, { path: { contains: w, mode: "insensitive" as const } }] })) } : {}),
    },
    orderBy: { lastAt: "desc" },
    take: Math.min(q.limit ?? 100, 300),
  });
  return rows.map((r) => ({ id: r.id, source: r.source, level: r.level, message: r.message, stack: r.stack, path: r.path, userId: r.userId, detail: r.detail, count: r.count, firstAt: r.firstAt.toISOString(), lastAt: r.lastAt.toISOString(), resolved: Boolean(r.resolvedAt) }));
}

export async function errorStats(now = new Date()) {
  const since = new Date(now.getTime() - 24 * 3600_000);
  const [open, day, bySource] = await Promise.all([
    db.errorLog.count({ where: { resolvedAt: null } }),
    db.errorLog.count({ where: { lastAt: { gte: since }, level: "ERROR" } }),
    db.errorLog.groupBy({ by: ["source"], where: { resolvedAt: null }, _count: { _all: true }, _sum: { count: true } }),
  ]);
  return { open, day, bySource: Object.fromEntries(bySource.map((b) => [b.source, { problems: b._count._all, times: b._sum.count ?? 0 }])) as Record<string, { problems: number; times: number }> };
}

export const resolveError = (id: string, resolved: boolean) => db.errorLog.updateMany({ where: { id }, data: { resolvedAt: resolved ? new Date() : null } });
export const deleteError = (id: string) => db.errorLog.deleteMany({ where: { id } });
export const clearErrors = (mode: "resolved" | "all") => db.errorLog.deleteMany({ where: mode === "resolved" ? { resolvedAt: { not: null } } : {} });

/** Old entries go: everything after 30 days, solved ones after 7. Called by the scheduler. */
export async function purgeOldErrors(now = new Date()): Promise<number> {
  const day = 86_400_000;
  const r = await db.errorLog.deleteMany({ where: { OR: [{ lastAt: { lt: new Date(now.getTime() - KEEP_DAYS * day) } }, { resolvedAt: { not: null }, lastAt: { lt: new Date(now.getTime() - KEEP_RESOLVED_DAYS * day) } }] } });
  return r.count;
}
