import type { FollowUpStatus } from "@/generated/prisma/enums";

/**
 * Allowed follow-up transitions. Every status change goes through `assertTransition`
 * so an illegal jump (e.g. RESOLVED → SENT) is a bug that throws, not silent data.
 *
 *   PENDING ─► PROCESSING ─► SENT ─(reply)─► USER_RESPONDED ─► RESOLVED
 *      ▲           │           └─(deadline)─► NO_RESPONSE ─► PENDING (retry) | EXPIRED
 *      └─(postpone: quiet hours / budget)─┘
 *   any non-terminal ─► CANCELLED (source changed/deleted)
 */
const ALLOWED: Record<FollowUpStatus, FollowUpStatus[]> = {
  PENDING: ["PROCESSING", "CANCELLED", "EXPIRED", "RESOLVED"],
  PROCESSING: ["SENT", "RESOLVED", "PENDING", "CANCELLED", "EXPIRED", "FAILED"],
  SENT: ["USER_RESPONDED", "NO_RESPONSE", "RESOLVED", "CANCELLED"],
  USER_RESPONDED: ["RESOLVED"],
  NO_RESPONSE: ["PENDING", "EXPIRED", "USER_RESPONDED", "RESOLVED", "CANCELLED"],
  RESOLVED: [],
  CANCELLED: [],
  EXPIRED: [],
  FAILED: [],
};

export const TERMINAL: FollowUpStatus[] = ["RESOLVED", "CANCELLED", "EXPIRED", "FAILED"];
export const OPEN_STATUSES: FollowUpStatus[] = ["PENDING", "PROCESSING", "SENT", "NO_RESPONSE", "USER_RESPONDED"];

export function canTransition(from: FollowUpStatus, to: FollowUpStatus) {
  return ALLOWED[from].includes(to);
}

export function assertTransition(from: FollowUpStatus, to: FollowUpStatus) {
  if (!canTransition(from, to)) throw new Error(`Illegal follow-up transition ${from} → ${to}`);
}
