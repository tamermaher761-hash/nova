import "server-only";
import { db } from "@/server/db/client";
import { throttle } from "@/server/security/shield";

/**
 * Support: a person writes to the owner, the owner answers from /admin/support, the answer shows up in the same thread (and as a
 * notification). Status: OPEN = waiting for us, ANSWERED = waiting for them, CLOSED = done (a reply from the person opens it again).
 */
export const CATEGORIES = ["billing", "bug", "idea", "account", "other"] as const;
export type Category = (typeof CATEGORIES)[number];
export const SUBJECT_MAX = 100;
export const BODY_MAX = 2000;
const MAX_OPEN = 5;

export class SupportError extends Error {
  constructor(public code: "too_many" | "too_many_open" | "invalid" | "not_found" | "closed") {
    super(code);
  }
}

const clean = (s: string, max: number) => s.replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f​-‏‪-‮﻿]/g, "").trim().slice(0, max);

export type TicketRow = { id: string; subject: string; category: string; status: string; updatedAt: string; createdAt: string; unreadFromStaff?: boolean };
export type MessageRow = { id: string; fromStaff: boolean; body: string; at: string };

export async function createTicket(userId: string, input: { subject: string; category: string; body: string }) {
  const subject = clean(input.subject, SUBJECT_MAX);
  const body = clean(input.body, BODY_MAX);
  if (subject.length < 3 || body.length < 5) throw new SupportError("invalid");
  const category = (CATEGORIES as readonly string[]).includes(input.category) ? input.category : "other";
  if (!(await throttle(`ticket:${userId}`, 5, 3600_000)).ok) throw new SupportError("too_many");
  if ((await db.supportTicket.count({ where: { userId, status: { not: "CLOSED" } } })) >= MAX_OPEN) throw new SupportError("too_many_open");
  const t = await db.supportTicket.create({ data: { userId, subject, category, messages: { create: { fromStaff: false, body } } } });
  return t.id;
}

export async function listTickets(userId: string): Promise<TicketRow[]> {
  const rows = await db.supportTicket.findMany({ where: { userId }, orderBy: { updatedAt: "desc" }, take: 50 });
  return rows.map((t) => ({ id: t.id, subject: t.subject, category: t.category, status: t.status, updatedAt: t.updatedAt.toISOString(), createdAt: t.createdAt.toISOString() }));
}

export async function getThread(userId: string, id: string): Promise<{ ticket: TicketRow; messages: MessageRow[] } | null> {
  const t = await db.supportTicket.findFirst({ where: { id, userId }, include: { messages: { orderBy: { createdAt: "asc" } } } }); // the owner only
  if (!t) return null;
  return {
    ticket: { id: t.id, subject: t.subject, category: t.category, status: t.status, updatedAt: t.updatedAt.toISOString(), createdAt: t.createdAt.toISOString() },
    messages: t.messages.map((m) => ({ id: m.id, fromStaff: m.fromStaff, body: m.body, at: m.createdAt.toISOString() })),
  };
}

export async function userReply(userId: string, id: string, text: string) {
  const body = clean(text, BODY_MAX);
  if (body.length < 2) throw new SupportError("invalid");
  const t = await db.supportTicket.findFirst({ where: { id, userId } });
  if (!t) throw new SupportError("not_found");
  if (!(await throttle(`ticket-reply:${userId}`, 20, 3600_000)).ok) throw new SupportError("too_many");
  await db.$transaction([db.supportMessage.create({ data: { ticketId: id, fromStaff: false, body } }), db.supportTicket.update({ where: { id }, data: { status: "OPEN", updatedAt: new Date() } })]);
}

export async function userClose(userId: string, id: string) {
  const r = await db.supportTicket.updateMany({ where: { id, userId, status: { not: "CLOSED" } }, data: { status: "CLOSED", updatedAt: new Date() } });
  if (!r.count) throw new SupportError("not_found");
}

// —— the owner's side ——

export async function adminList(status?: string) {
  const rows = await db.supportTicket.findMany({
    where: status && status !== "ALL" ? { status } : {},
    orderBy: [{ updatedAt: "desc" }],
    take: 100,
    include: { user: { select: { name: true, email: true } }, messages: { orderBy: { createdAt: "asc" } } },
  });
  return rows.map((t) => ({
    id: t.id,
    subject: t.subject,
    category: t.category,
    status: t.status,
    updatedAt: t.updatedAt.toISOString(),
    user: { name: t.user.name, email: t.user.email },
    messages: t.messages.map((m) => ({ id: m.id, fromStaff: m.fromStaff, body: m.body, at: m.createdAt.toISOString() })),
  }));
}

export async function adminCounts() {
  const g = await db.supportTicket.groupBy({ by: ["status"], _count: { _all: true } });
  const n = (s: string) => g.find((x) => x.status === s)?._count._all ?? 0;
  return { open: n("OPEN"), answered: n("ANSWERED"), closed: n("CLOSED") };
}

/** The owner answers: the ticket becomes ANSWERED and the person gets a notification that opens the thread. */
export async function adminReply(id: string, text: string, close: boolean) {
  const body = clean(text, BODY_MAX);
  if (body.length < 1) throw new SupportError("invalid");
  const t = await db.supportTicket.findUnique({ where: { id } });
  if (!t) throw new SupportError("not_found");
  await db.$transaction([
    db.supportMessage.create({ data: { ticketId: id, fromStaff: true, body } }),
    db.supportTicket.update({ where: { id }, data: { status: close ? "CLOSED" : "ANSWERED", updatedAt: new Date() } }),
    db.notification.create({ data: { userId: t.userId, channel: "IN_APP", status: "SENT", title: "رد من الدعم", body: body.slice(0, 140), url: `/support?t=${id}`, proactive: false, sentAt: new Date() } }),
  ]);
}

export async function adminClose(id: string) {
  const r = await db.supportTicket.updateMany({ where: { id, status: { not: "CLOSED" } }, data: { status: "CLOSED", updatedAt: new Date() } });
  if (!r.count) throw new SupportError("not_found");
}

/** Everything the support page shows: the person's tickets, newest activity first, each with its messages. */
export async function listThreads(userId: string) {
  const rows = await db.supportTicket.findMany({ where: { userId }, orderBy: { updatedAt: "desc" }, take: 20, include: { messages: { orderBy: { createdAt: "asc" } } } });
  return rows.map((t) => ({
    id: t.id,
    subject: t.subject,
    category: t.category,
    status: t.status,
    updatedAt: t.updatedAt.toISOString(),
    messages: t.messages.map((m) => ({ id: m.id, fromStaff: m.fromStaff, body: m.body, at: m.createdAt.toISOString() })),
  }));
}
export type Thread = Awaited<ReturnType<typeof listThreads>>[number];
