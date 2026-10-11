import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let recall: typeof import("./recall").recall;
let memory: typeof import("@/server/services/memory.service");
let learn: typeof import("@/server/companion/learn");
let expenses: typeof import("@/server/services/expense.service");
let ctx: import("@/server/services/context").ServiceContext;
let conversationId: string;
const NOW = new Date("2026-10-15T09:00:00Z");

before(async () => {
  ({ db } = await import("@/server/db/client"));
  ({ recall } = await import("./recall"));
  memory = await import("@/server/services/memory.service");
  learn = await import("@/server/companion/learn");
  expenses = await import("@/server/services/expense.service");
  const u = await db.user.create({ data: { name: "Maher", email: "recall@t.com" } });
  await db.userPreference.create({ data: { userId: u.id, timezone: "Asia/Amman", autoMemory: true, memoryEnabled: true } });
  conversationId = (await db.conversation.create({ data: { userId: u.id } })).id;
  ctx = { userId: u.id, timezone: "Asia/Amman", actor: "USER", now: NOW };
});

describe("deeper memory", () => {
  test("a moment with a person and a date is stored, shown with its date, and found by the person or by the words", async () => {
    const m = await memory.saveMemory(ctx, { content: "أحمد حكاله إنه رح يسافر على دبي بالشهر الجاي", category: "EPISODE", person: "أحمد", happenedOn: "2026-10-08" });
    assert.deepEqual([m.category, m.person, m.happenedOn], ["EPISODE", "أحمد", "2026-10-08"]);
    await memory.saveMemory(ctx, { content: "بيحب القهوة بدون سكر", category: "PREFERENCE" });
    const byPerson = await recall(ctx, { query: "شو حكالي", person: "أحمد" });
    assert.equal(byPerson.memories[0].person, "أحمد");
    assert.equal(byPerson.memories[0].when, "2026-10-08");
    const byWords = await recall(ctx, { query: "دبي" });
    assert.match(byWords.memories[0].text, /دبي/);
  });
  test("dates narrow it: last week yes, last month no", async () => {
    assert.equal((await recall(ctx, { query: "دبي", from: "2026-10-05", to: "2026-10-12" })).memories.length, 1);
    assert.equal((await recall(ctx, { query: "دبي", from: "2026-09-01", to: "2026-09-30" })).memories.length, 0);
  });
  test("chats, notes, tasks, events and spending are searched together, with dates", async () => {
    await db.message.create({ data: { userId: ctx.userId, conversationId, role: "USER", content: "رحت عند دكتور الأسنان اليوم", createdAt: new Date("2026-10-02T10:00:00Z") } });
    await db.note.create({ data: { userId: ctx.userId, title: "دكتور الأسنان", content: "الموعد الجاي بعد 6 شهور" } });
    await db.task.create({ data: { userId: ctx.userId, title: "أدفع حساب دكتور الأسنان" } });
    await expenses.addExpense(ctx, { amount: 45, merchant: "عيادة الأسنان", category: "HEALTH", date: "2026-10-02" });
    const r = await recall(ctx, { query: "الأسنان" });
    assert.equal(r.messages.length, 1);
    assert.match(r.messages[0].when, /^2026-10-02/);
    assert.deepEqual(new Set(r.other.map((x) => x.type)), new Set(["note", "task", "expense"]));
    assert.equal(r.other.find((x) => x.type === "expense")?.when, "2026-10-02");
  });
  test("it only ever looks at the asker's own life", async () => {
    const other = await db.user.create({ data: { name: "Other", email: "recall2@t.com" } });
    await memory.saveMemory({ userId: other.id, timezone: "Asia/Amman", actor: "USER" }, { content: "سر الآخر: دبي", category: "FACT" });
    const r = await recall(ctx, { query: "دبي" });
    assert.ok(r.memories.every((m) => !m.text.includes("سر الآخر")));
  });
  test("the background learner saves moments with person + date (and never a malformed date)", async () => {
    const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };
    const reply = '[{"content":"ستي وعدتني تعلمني أعمل المنسف","category":"EPISODE","person":"ستي","when":"2026-10-14"},{"content":"بيشتغل مهندس","category":"FACT","person":null,"when":"أمس"}]';
    const model = new MockLanguageModelV4({ doGenerate: async () => ({ content: [{ type: "text", text: reply }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] }) });
    await learn.learnAfterTurn({ ctx, conversationId, model, userText: "أنا بشتغل مهندس وستي وعدتني تعلمني المنسف", replyText: "حلو" });
    const mems = await memory.listMemories(ctx);
    const ep = mems.find((m) => m.content.includes("المنسف"));
    assert.deepEqual([ep?.category, ep?.person, ep?.happenedOn], ["EPISODE", "ستي", "2026-10-14"]);
    assert.equal(mems.find((m) => m.content.includes("مهندس"))?.happenedOn, null, "a «when» that is not a date is dropped");
  });
});
