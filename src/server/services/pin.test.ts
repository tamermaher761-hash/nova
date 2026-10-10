import { before, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let svc: typeof import("./conversation.service");

before(async () => {
  ({ db } = await import("@/server/db/client"));
  svc = await import("./conversation.service");
});

test("a pinned chat stays at the top, in the list and in search, and only its owner can pin it", async () => {
  const me = await db.user.create({ data: { name: "P", email: "pin@t.com" } });
  const other = await db.user.create({ data: { name: "O", email: "other@t.com" } });
  const old = await db.conversation.create({ data: { userId: me.id, title: "قديمة مثبتة", updatedAt: new Date("2026-01-01") } });
  const fresh = await db.conversation.create({ data: { userId: me.id, title: "جديدة مثبتة؟" } });
  for (const c of [old, fresh]) await db.message.create({ data: { userId: me.id, conversationId: c.id, role: "USER", content: "مرحبا بالجميع", parts: [] } });

  await svc.setPinned(me.id, old.id, true);
  const list = await svc.searchConversations(me.id);
  assert.deepEqual(list.map((c) => c.id), [old.id, fresh.id]);
  assert.equal(list[0].pinned, true);
  assert.equal((await svc.searchConversations(me.id, "مرحبا"))[0].id, old.id, "pinned first in search too");

  await assert.rejects(() => svc.setPinned(other.id, fresh.id, true), "someone else's chat");
  await svc.setPinned(me.id, old.id, false);
  assert.deepEqual((await svc.searchConversations(me.id)).map((c) => c.id), [fresh.id, old.id]);
});
