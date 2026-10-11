import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let learn: typeof import("./learn");
let buildTools: typeof import("@/server/ai/tools").buildTools;

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };
/** A model that answers each generateText call with the next canned text. */
function canned(...texts: string[]) {
  let i = 0;
  const prompts: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (o) => {
      prompts.push(JSON.stringify(o.prompt));
      return { content: [{ type: "text", text: texts[Math.min(i++, texts.length - 1)] }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] };
    },
  });
  return { model, prompts };
}

before(async () => {
  ({ db } = await import("@/server/db/client"));
  learn = await import("./learn");
  ({ buildTools } = await import("@/server/ai/tools"));
});

async function user(email: string) {
  const u = await db.user.create({ data: { name: "Maher", email } });
  await db.userPreference.create({ data: { userId: u.id, timezone: "Asia/Amman" } });
  const c = await db.conversation.create({ data: { userId: u.id } });
  return { ctx: { userId: u.id, timezone: "Asia/Amman", actor: "USER" as const }, conversationId: c.id };
}

describe("learning after a turn", () => {
  test("parseJson digs JSON out of prose / code fences", () => {
    assert.deepEqual(learn.parseJson('sure:\n```json\n[{"a":1}]\n```'), [{ a: 1 }]);
    assert.deepEqual(learn.parseJson('[] '), []);
    assert.equal(learn.parseJson("nothing here"), null);
  });

  test("auto-memory saves durable facts, never sensitive ones, never duplicates", async () => {
    const { ctx, conversationId } = await user("l1@t.com");
    const { model } = canned(
      JSON.stringify([
        { content: "بيحب القهوة بدون سكر", category: "PREFERENCE" },
        { content: "كلمة السر تبعته 1234", category: "FACT" },
        { content: "أخوه اسمه سامي", category: "RELATIONSHIP" },
      ]),
      "- لهجة شامية\n- رسائل قصيرة",
    );
    await learn.learnAfterTurn({ ctx, conversationId, model, userText: "أنا بحب القهوة بلا سكر وأخوي سامي جاي بكرا", replyText: "حلو!" });
    const saved = (await db.memory.findMany({ where: { userId: ctx.userId } })).map((m) => m.content).sort();
    assert.deepEqual(saved, ["أخوه اسمه سامي", "بيحب القهوة بدون سكر"]);

    // same facts again → no duplicates
    const again = canned(JSON.stringify([{ content: "بيحب القهوة بدون سكر", category: "PREFERENCE" }]));
    await learn.learnAfterTurn({ ctx, conversationId, model: again.model, userText: "تذكر القهوة بدون سكر ها", replyText: "أكيد" });
    assert.equal(await db.memory.count({ where: { userId: ctx.userId } }), 2);
  });

  test("auto-memory off → nothing is saved", async () => {
    const { ctx, conversationId } = await user("l2@t.com");
    await db.userPreference.update({ where: { userId: ctx.userId }, data: { autoMemory: false } });
    const { model } = canned(JSON.stringify([{ content: "بيلعب كرة قدم كل جمعة", category: "ROUTINE" }]));
    await learn.learnAfterTurn({ ctx, conversationId, model, userText: "أنا بلعب فوتبول كل جمعة", replyText: "حلو" });
    assert.equal(await db.memory.count({ where: { userId: ctx.userId } }), 0);
  });

  test("memories are mined in batches (one cheap call per few messages), sooner for personal news", async () => {
    const { ctx, conversationId } = await user("l6@t.com");
    const { model, prompts } = canned(JSON.stringify([{ content: "بيروح عالنادي كل خميس", category: "ROUTINE" }]));
    const say = (t: string) => learn.learnAfterTurn({ ctx, conversationId, model, userText: t, replyText: "تمام" });
    await say("شو رأيك بفيلم إنترستيلر؟");
    await say("طيب واشرحلي الثقوب السوداء");
    await say("تمام"); // too short to teach anything
    await say("وكيف بتتكون النجوم؟");
    assert.equal(prompts.length, 0, "3 real messages → still batching");
    await say("وشو الفرق بين النجم والكوكب؟");
    assert.equal(prompts.length, 1, "4th message → one call for the whole batch");
    assert.match(prompts[0], /إنترستيلر/);
    assert.match(prompts[0], /الكوكب/);
    await say("بروح عالنادي كل خميس بالليل"); // personal cue? no "أنا" — but "كل" alone isn't one
    await say("أنا بشتغل مبرمج من البيت");
    assert.equal(prompts.length, 2, "personal news is learned right away");
  });

  test("the summary folds exactly when the chat window is full, keeping the newest messages verbatim", async () => {
    const { ctx, conversationId } = await user("l5@t.com");
    const t0 = Date.now() - 3_600_000;
    for (let i = 0; i < learn.FOLD_AT; i++)
      await db.message.create({ data: { userId: ctx.userId, conversationId, role: i % 2 ? "ASSISTANT" : "USER", content: `رسالة ${i}`, createdAt: new Date(t0 + i * 1000) } });
    const { model } = canned("- حكينا عن أشياء كثيرة");
    await learn.learnAfterTurn({ ctx, conversationId, model, userText: "ok", replyText: "ok" });
    const conv = await db.conversation.findUniqueOrThrow({ where: { id: conversationId } });
    assert.equal(conv.summary, "- حكينا عن أشياء كثيرة");
    const left = await db.message.count({ where: { conversationId, createdAt: { gt: conv.summarizedUntil! } } });
    assert.equal(left, learn.KEEP_AFTER_FOLD);
  });

  test("style profile is learned once there are enough messages", async () => {
    const { ctx, conversationId } = await user("l3@t.com");
    for (let i = 0; i < 7; i++) await db.message.create({ data: { userId: ctx.userId, conversationId, role: "USER", content: `هلا ${i} شو الوضع` } });
    const { model } = canned("- لهجة أردنية\n- رسائل قصيرة جداً"); // small talk → no memory call, straight to style
    await learn.learnAfterTurn({ ctx, conversationId, model, userText: "هلا كيفك يا زلمة", replyText: "تمام" });
    const p = await db.userPreference.findUniqueOrThrow({ where: { userId: ctx.userId } });
    assert.match(p.styleProfile ?? "", /أردنية/);
  });

  test("search_history finds things said long ago, even in cleared chats", async () => {
    const { ctx, conversationId } = await user("l4@t.com");
    await db.message.create({ data: { userId: ctx.userId, conversationId, role: "USER", content: "بدي أسافر على تركيا بالصيف مع صحابي", createdAt: new Date("2026-06-01T10:00:00Z") } });
    await db.conversation.update({ where: { id: conversationId }, data: { archivedAt: new Date() } });
    const tools = buildTools(ctx, { conversationId, confirmationMode: "SMART" });
    const r = (await tools.search_history.execute!({ query: "تركيا" }, { toolCallId: "x", messages: [], context: {} } as never)) as { messages: { text: string; when: string }[] };
    assert.equal(r.messages.length, 1);
    assert.match(r.messages[0].text, /تركيا/);
    assert.match(r.messages[0].when, /^2026-06-01/);
  });
});

describe("memory extraction gating (no LLM needed)", () => {
  test("greetings, acks and pure commands are never mined; personal statements always are", async () => {
    const { worthMining } = await import("./learn");
    for (const t of ["مرحبا", "تمام", "شكراً", "آه", "شو الأخبار؟", "ضيفلي موعد دكتور بكرا الساعة 10"]) assert.equal(worthMining(t), false, t);
    for (const t of ["أنا بشتغل من 9 للـ5", "تذكر أن عيد ميلاد أخوي يوم 5 أيار", "أنا بحب القهوة", "هدفي أخسر 5 كيلو", "أنا ساكن بعمان"]) assert.equal(worthMining(t), true, t);
  });
});

describe("heavy history folds early", () => {
  test("14 big messages (well under FOLD_AT) fold because of their weight; the kept tail shrinks to ≥4", async () => {
    const { ctx, conversationId } = await user("fold-heavy@t.com");
    const t0 = Date.now() - 3_600_000;
    const big = "كلام طويل ".repeat(220); // ≈ 600+ tokens
    for (let i = 0; i < 14; i++)
      await db.message.create({
        data: { userId: ctx.userId, conversationId, role: i % 2 ? "ASSISTANT" : "USER", content: big, parts: [{ type: "text", text: big }], createdAt: new Date(t0 + i * 1000) },
      });
    const { model } = canned("- ملخص");
    await learn.learnAfterTurn({ ctx, conversationId, model, userText: "ok", replyText: "ok" });
    const conv = await db.conversation.findUniqueOrThrow({ where: { id: conversationId } });
    assert.equal(conv.summary, "- ملخص");
    const left = await db.message.count({ where: { conversationId, createdAt: { gt: conv.summarizedUntil! } } });
    assert.ok(left >= 4 && left < learn.KEEP_AFTER_FOLD, `kept ${left}`);
  });

  test("10 SHORT messages do not fold (no churn of the cached history)", async () => {
    const { ctx, conversationId } = await user("fold-short@t.com");
    const t0 = Date.now() - 3_600_000;
    for (let i = 0; i < 10; i++) await db.message.create({ data: { userId: ctx.userId, conversationId, role: i % 2 ? "ASSISTANT" : "USER", content: `رسالة ${i}`, createdAt: new Date(t0 + i * 1000) } });
    const { model } = canned("- ملخص");
    await learn.learnAfterTurn({ ctx, conversationId, model, userText: "ok", replyText: "ok" });
    assert.equal((await db.conversation.findUniqueOrThrow({ where: { id: conversationId } })).summary, null);
  });
});
