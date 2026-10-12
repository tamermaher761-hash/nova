import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { setupTestDatabase } from "@/test/db";
import { NotFoundError } from "@/server/errors";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let svc: typeof import("./conversation.service");
let runChatTurn: typeof import("@/server/ai/agent").runChatTurn;
let recall: typeof import("@/server/ai/recall").recall;
let memory: typeof import("./memory.service");
let ctx: { userId: string; timezone: string; actor: "USER"; now: Date; name: string };
const NOW = new Date("2026-10-15T09:00:00Z");
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };

before(async () => {
  ({ db } = await import("@/server/db/client"));
  svc = await import("./conversation.service");
  ({ runChatTurn } = await import("@/server/ai/agent"));
  ({ recall } = await import("@/server/ai/recall"));
  memory = await import("./memory.service");
  const u = await db.user.create({ data: { name: "Maher", email: "hidden@t.com" } });
  ctx = { userId: u.id, timezone: "Asia/Amman", actor: "USER", now: NOW, name: "Maher" };
});

describe("hidden chats", () => {
  test("they exist, but not in the list, the search, or as the «main» chat", async () => {
    const normal = await svc.createConversation(ctx.userId);
    await db.message.create({ data: { userId: ctx.userId, conversationId: normal.id, role: "USER", content: "كلمة-عادية" } });
    const hidden = await svc.createConversation(ctx.userId, { incognito: true });
    assert.equal(hidden.incognito, true);
    assert.notEqual(hidden.id, normal.id);
    await db.message.create({ data: { userId: ctx.userId, conversationId: hidden.id, role: "USER", content: "كلمة-سرية" } });
    await db.conversation.update({ where: { id: hidden.id }, data: { title: "كلمة-سرية" } });

    assert.ok(!(await svc.listConversations(ctx.userId)).some((c) => c.id === hidden.id));
    assert.deepEqual((await svc.searchConversations(ctx.userId)).map((c) => c.id), [normal.id]);
    assert.equal((await svc.searchConversations(ctx.userId, "كلمة-سرية")).length, 0, "not found by title or by words");
    assert.equal((await svc.searchConversations(ctx.userId, "كلمة-عادية")).length, 1);
    await db.conversation.update({ where: { id: hidden.id }, data: { updatedAt: new Date(Date.now() + 5000) } });
    assert.equal((await svc.getMainConversation(ctx.userId)).id, normal.id, "/chat never opens a hidden chat");
  });
  test("asking for another one reuses the empty one; a normal new chat is unaffected", async () => {
    const a = await svc.createConversation(ctx.userId, { incognito: true });
    await db.message.deleteMany({ where: { conversationId: a.id } });
    assert.equal((await svc.createConversation(ctx.userId, { incognito: true })).id, a.id);
    assert.equal((await svc.createConversation(ctx.userId)).incognito, false);
  });
  test("what is said in one is not found by «what did I tell you», not even by the assistant's own search", async () => {
    await memory.saveMemory(ctx, { content: "ذاكرة عادية عن الشاي", category: "FACT" });
    const hidden = await svc.createConversation(ctx.userId, { incognito: true });
    await db.message.create({ data: { userId: ctx.userId, conversationId: hidden.id, role: "USER", content: "قلتلك سر عن البرتقال" } });
    const r = await recall(ctx, { query: "البرتقال" });
    assert.equal(r.messages.length, 0);
  });
  test("ending one erases it (and its messages) for good; others are archived as before", async () => {
    const hidden = await svc.createConversation(ctx.userId, { incognito: true });
    await db.message.create({ data: { userId: ctx.userId, conversationId: hidden.id, role: "USER", content: "x" } });
    await svc.archiveConversation(ctx.userId, hidden.id);
    assert.equal(await db.conversation.count({ where: { id: hidden.id } }), 0);
    assert.equal(await db.message.count({ where: { conversationId: hidden.id } }), 0);
    const normal = await db.conversation.create({ data: { userId: ctx.userId } });
    await svc.archiveConversation(ctx.userId, normal.id);
    assert.ok((await db.conversation.findUnique({ where: { id: normal.id } }))?.archivedAt);
  });
  test("an idle one disappears: swept by the scheduler, and refused when opened late", async () => {
    const old = new Date(Date.now() - 3 * 3600_000);
    const stale = await db.conversation.create({ data: { userId: ctx.userId, incognito: true } });
    const oldNormal = await db.conversation.create({ data: { userId: ctx.userId } });
    await db.$executeRaw`UPDATE "conversation" SET "updatedAt" = ${old} WHERE id IN (${stale.id}, ${oldNormal.id})`;
    const fresh = await db.conversation.create({ data: { userId: ctx.userId, incognito: true } });
    assert.ok((await svc.purgeStaleIncognito()) >= 1);
    assert.equal(await db.conversation.count({ where: { id: stale.id } }), 0);
    assert.equal(await db.conversation.count({ where: { id: oldNormal.id } }), 1, "a normal old chat is never swept");
    assert.equal(await db.conversation.count({ where: { id: fresh.id } }), 1);

    const late = await db.conversation.create({ data: { userId: ctx.userId, incognito: true } });
    await db.$executeRaw`UPDATE "conversation" SET "updatedAt" = ${new Date(Date.now() - 3 * 3600_000)} WHERE id = ${late.id}`;
    await assert.rejects(svc.getConversation(ctx.userId, late.id), NotFoundError);
    assert.equal(await db.conversation.count({ where: { id: late.id } }), 0);
  });
});

describe("what Oplex does inside a hidden chat", () => {
  function model() {
    const prompts: string[] = [];
    const chunks = (): LanguageModelV4StreamPart[] => [
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: "تمام" },
      { type: "text-end", id: "t" },
      { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
    ];
    const m = new MockLanguageModelV4({
      doStream: async (o) => {
        prompts.push(JSON.stringify({ prompt: o.prompt, tools: (o.tools ?? []).map((t) => t.name) }));
        return { stream: simulateReadableStream({ chunks: chunks() }) };
      },
    });
    return { m, prompts };
  }
  test("none of their data reaches the model, only harmless tools are offered, and the chat says it is hidden", async () => {
    await memory.saveMemory(ctx, { content: "بيحب الكنافة النابلسية كثير", category: "PREFERENCE" });
    await db.event.create({ data: { userId: ctx.userId, title: "اجتماع-سري-الساعة-خمسة", timezone: "Asia/Amman", startAt: new Date("2026-10-16T10:00:00Z"), endAt: new Date("2026-10-16T11:00:00Z") } });
    const hidden = await svc.createConversation(ctx.userId, { incognito: true });
    const { m, prompts } = model();
    const res = await runChatTurn({ ctx, conversationId: hidden.id, text: "ضيفلي موعد بكرا وشو بحب آكل؟", model: m, confirmationMode: "SMART" });
    await res.text();
    await new Promise((r) => setTimeout(r, 50));
    const sent = prompts.join("\n");
    assert.doesNotMatch(sent, /الكنافة النابلسية/, "no memory");
    assert.doesNotMatch(sent, /اجتماع-سري/, "no calendar");
    assert.match(sent, /HIDDEN CHAT/);
    const offered = prompts.flatMap((p) => (JSON.parse(p) as { tools: string[] }).tools);
    assert.ok(offered.every((t) => ["calculate", "get_weather", "check_link", "browser_search"].includes(t)), `only harmless tools: ${offered}`);
    assert.equal(await db.event.count({ where: { userId: ctx.userId, title: { contains: "بكرا" } } }), 0);
  });
  test("a normal chat of the same person still sees the memory (hidden mode is per chat)", async () => {
    const normal = await svc.createConversation(ctx.userId);
    const { m, prompts } = model();
    const res = await runChatTurn({ ctx, conversationId: normal.id, text: "شو بحب آكل؟", model: m, confirmationMode: "SMART" });
    await res.text();
    assert.match(prompts.join("\n"), /الكنافة النابلسية/);
  });
});
