import { before, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let s: typeof import("./service");

before(async () => {
  ({ db } = await import("@/server/db/client"));
  s = await import("./service");
});

const user = (email: string) => db.user.create({ data: { name: email.split("@")[0], email } });

test("a ticket: written, answered by the owner (the person is notified), replied to, closed — and only its owner can see it", async () => {
  const a = await user("sup-a@t.com");
  const b = await user("sup-b@t.com");
  const id = await s.createTicket(a.id, { subject: "دفعت وما اشتغل Pro", category: "billing", body: "رقم الفاتورة 1234" });
  assert.equal((await s.listTickets(a.id))[0].status, "OPEN");
  assert.equal((await s.listTickets(b.id)).length, 0);
  assert.equal(await s.getThread(b.id, id), null, "another person can't open it");
  await assert.rejects(() => s.userReply(b.id, id, "hello"), s.SupportError);

  await s.adminReply(id, "تم التفعيل، شكراً", false);
  const t = await s.getThread(a.id, id);
  assert.equal(t!.ticket.status, "ANSWERED");
  assert.deepEqual(t!.messages.map((m) => m.fromStaff), [false, true]);
  const note = await db.notification.findFirst({ where: { userId: a.id } });
  assert.equal(note?.channel, "IN_APP");
  assert.equal(note?.url, `/support?t=${id}`);
  assert.equal(note?.readAt, null);

  await s.userReply(a.id, id, "ممتاز، اشتغل");
  assert.equal((await s.getThread(a.id, id))!.ticket.status, "OPEN", "a reply opens it again");
  await s.userClose(a.id, id);
  assert.equal((await s.getThread(a.id, id))!.ticket.status, "CLOSED");
  await assert.rejects(() => s.userClose(a.id, id), s.SupportError, "already closed");
  assert.deepEqual(await s.adminCounts(), { open: 0, answered: 0, closed: 1 });
});

test("input is cleaned and limited: too short is refused, hidden characters removed, text capped, categories whitelisted", async () => {
  const u = await user("sup-c@t.com");
  await assert.rejects(() => s.createTicket(u.id, { subject: "ab", category: "bug", body: "long enough body" }), s.SupportError);
  await assert.rejects(() => s.createTicket(u.id, { subject: "fine subject", category: "bug", body: "x" }), s.SupportError);
  const id = await s.createTicket(u.id, { subject: "عنوان‮ عادي", category: "<script>", body: "a".repeat(5000) });
  const t = await s.getThread(u.id, id);
  assert.equal(t!.ticket.subject, "عنوان عادي");
  assert.equal(t!.ticket.category, "other");
  assert.equal(t!.messages[0].body.length, s.BODY_MAX);
});

test("a person can't flood: at most 5 tickets an hour and 5 open at once", async () => {
  const u = await user("sup-d@t.com");
  for (let i = 0; i < 5; i++) await s.createTicket(u.id, { subject: `مشكلة ${i}`, category: "bug", body: "تفاصيل المشكلة هون" });
  await assert.rejects(() => s.createTicket(u.id, { subject: "السادسة", category: "bug", body: "تفاصيل المشكلة هون" }), (e: unknown) => e instanceof s.SupportError && (e.code === "too_many" || e.code === "too_many_open"));
});

test("the owner's list can be filtered by status and carries the person and the thread", async () => {
  const u = await user("sup-e@t.com");
  const id = await s.createTicket(u.id, { subject: "اقتراح", category: "idea", body: "ضيفوا وضع داكن أكثر" });
  const open = await s.adminList("OPEN");
  const mine = open.find((t) => t.id === id)!;
  assert.equal(mine.user.email, "sup-e@t.com");
  assert.equal(mine.messages.length, 1);
  await s.adminClose(id);
  assert.ok(!(await s.adminList("OPEN")).some((t) => t.id === id));
  assert.ok((await s.adminList("CLOSED")).some((t) => t.id === id));
});
