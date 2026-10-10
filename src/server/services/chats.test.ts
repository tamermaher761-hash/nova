import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let svc: typeof import("./conversation.service");

before(async () => {
  ({ db } = await import("@/server/db/client"));
  svc = await import("./conversation.service");
});

let n = 0;
const user = async () => (await db.user.create({ data: { name: "U", email: `chat${n++}@t.com` } })).id;
async function chat(userId: string, title: string | null, messages: string[], ago = 0) {
  const c = await db.conversation.create({ data: { userId, title, updatedAt: new Date(Date.now() - ago * 60_000) } });
  for (const [i, content] of messages.entries())
    await db.message.create({ data: { userId, conversationId: c.id, role: i % 2 ? "ASSISTANT" : "USER", content, parts: [{ type: "text", text: content }] as never } });
  return c;
}

describe("many chats", () => {
  test("the list shows non-empty chats, newest first; empty ones are hidden", async () => {
    const u = await user();
    const a = await chat(u, "الفيزياء", ["حل مسألة"], 30);
    const b = await chat(u, "رحلة تركيا", ["بدي أسافر"], 5);
    await chat(u, null, []); // a blank new chat
    const list = await svc.searchConversations(u);
    assert.deepEqual(list.map((c) => c.id), [b.id, a.id]);
  });

  test("search finds chats by title AND by what was said, with a snippet; never other users' chats", async () => {
    const u = await user();
    const other = await user();
    const t = await chat(u, "رحلة تركيا", ["بدي أسافر على اسطنبول بالصيف"], 10);
    const m = await chat(u, "واجب الرياضيات", ["شو الحل لمعادلة الدرجة الثانية؟", "بنستعمل القانون العام والمميّز"], 20);
    await chat(other, "رحلة تركيا", ["سري جدا اسطنبول"], 1);
    const byTitle = await svc.searchConversations(u, "تركيا");
    assert.deepEqual(byTitle.map((c) => c.id), [t.id]);
    const byMessage = await svc.searchConversations(u, "المميّز");
    assert.equal(byMessage.length, 1);
    assert.equal(byMessage[0].id, m.id);
    assert.match(byMessage[0].snippet ?? "", /المميّز/);
    const both = await svc.searchConversations(u, "اسطنبول");
    assert.deepEqual(both.map((c) => c.id), [t.id], "only my chat — the other user's 'اسطنبول' never shows");
    assert.deepEqual(await svc.searchConversations(u, "غير موجود أبدا"), []);
  });

  test("rename is owner-only and trims; delete archives (and hides) one chat, leaving the rest", async () => {
    const u = await user();
    const other = await user();
    const a = await chat(u, "قديم", ["x"]);
    const b = await chat(u, "ثاني", ["y"]);
    assert.equal(await svc.renameConversation(u, a.id, "  اسم   جديد  "), "اسم جديد");
    await assert.rejects(() => svc.renameConversation(other, a.id, "سرقة"));
    assert.equal((await db.conversation.findUniqueOrThrow({ where: { id: a.id } })).title, "اسم جديد");
    await svc.archiveConversation(u, a.id);
    assert.deepEqual((await svc.searchConversations(u)).map((c) => c.id), [b.id]);
    await assert.rejects(() => svc.getConversation(u, a.id), "an archived chat can't be opened");
    await assert.rejects(() => svc.archiveConversation(other, b.id), "nor deleted by someone else");
  });

  test("a chat can be opened by id only by its owner", async () => {
    const u = await user();
    const other = await user();
    const c = await chat(u, "خاص", ["سر"]);
    assert.equal((await svc.getConversation(u, c.id)).id, c.id);
    await assert.rejects(() => svc.getConversation(other, c.id));
  });
});
