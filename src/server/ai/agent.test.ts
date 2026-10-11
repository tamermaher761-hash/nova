import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let runChatTurn: typeof import("./agent").runChatTurn;
let decidePendingAction: typeof import("./actions").decidePendingAction;

const NOW = new Date("2026-10-08T09:00:00Z"); // Thu 12:00 Amman
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

/** Scripted model: each step either calls one tool or answers with text. */
function scriptedModel(steps: ({ tool: string; input: object } | { text: string })[]) {
  let i = 0;
  const prompts: unknown[] = [];
  const model = new MockLanguageModelV4({
    doStream: async (options) => {
      prompts.push(options.prompt);
      const step = steps[Math.min(i++, steps.length - 1)];
      const chunks: LanguageModelV4StreamPart[] =
        "tool" in step
          ? [
              { type: "tool-call" as const, toolCallId: `call-${i}`, toolName: step.tool, input: JSON.stringify(step.input) },
              { type: "finish" as const, finishReason: { unified: "tool-calls" as const, raw: undefined }, usage },
            ]
          : [
              { type: "text-start" as const, id: "t" },
              { type: "text-delta" as const, id: "t", delta: step.text },
              { type: "text-end" as const, id: "t" },
              { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage },
            ];
      return { stream: simulateReadableStream({ chunks }) };
    },
  });
  return { model, prompts };
}

async function newUser(email: string) {
  const u = await db.user.create({ data: { name: "Maher", email } });
  return { userId: u.id, timezone: "Asia/Amman", actor: "USER" as const, now: NOW, name: "Maher" };
}

async function convId(userId: string) {
  const { getMainConversation } = await import("@/server/services/conversation.service");
  return (await getMainConversation(userId)).id;
}

async function drain(res: Response) {
  await res.text();
  await new Promise((r) => setTimeout(r, 50)); // let onEnd persist
}

before(async () => {
  ({ db } = await import("@/server/db/client"));
  ({ runChatTurn } = await import("./agent"));
  ({ decidePendingAction } = await import("./actions"));
});

type P = { role: string; content: string | { type: string; text?: string }[] }[];
const textOf = (m: P[number]) => (typeof m.content === "string" ? m.content : m.content.map((c) => c.text ?? "").join(""));

describe("chat turn", () => {
  test("an English message gets the «not Arabic» reminder on its own message, however Arabic the chat so far is", async () => {
    const ctx = await newUser("lang@ai.com");
    const conversationId = await convId(ctx.userId);
    const a = scriptedModel([{ text: "أهلين" }]);
    await drain(await runChatTurn({ conversationId, ctx, text: "كيفك؟", model: a.model, confirmationMode: "SMART" }));
    const b = scriptedModel([{ text: "Sure" }]);
    await drain(await runChatTurn({ conversationId, ctx, text: "how to fly", model: b.model, confirmationMode: "SMART" }));
    const p = b.prompts[0] as P;
    assert.match(textOf(p[p.length - 1]), /NOT in Arabic/);
    assert.doesNotMatch(textOf(p[0]), /LANGUAGE OF THIS MESSAGE/, "it rides on the newest message, not the cached system prompt");
  });

  test("prompt caching: the prefix (system + history) stays identical; live data rides only on the newest message", async () => {
    const ctx = await newUser("cache@ai.com");
    const conversationId = await convId(ctx.userId);
    const a = scriptedModel([{ tool: "create_task", input: { title: "أشتري هدية لأمي", due_date: "2026-10-09" } }, { text: "تمام" }]);
    await drain(await runChatTurn({ conversationId, ctx, text: "بكرا لازم أشتري هدية لأمي", model: a.model, confirmationMode: "SMART" }));
    const b = scriptedModel([{ text: "أهلين" }]);
    await drain(await runChatTurn({ conversationId, ctx: { ...ctx, now: new Date(NOW.getTime() + 5 * 60_000) }, text: "كيفك؟", model: b.model, confirmationMode: "SMART" }));

    const p1 = a.prompts[0] as P;
    const p2 = b.prompts[0] as P;
    assert.equal(p1[0].role, "system");
    // Small talk gets the SHORT system prompt (no organizer rules); agenda messages get the full one — each is constant for its kind.
    assert.doesNotMatch(textOf(p2[0]), /Agenda rules/);
    assert.match(textOf(p1[0]), /Agenda rules/);
    assert.ok(textOf(p2[0]).length < textOf(p1[0]).length * 0.65, "the lite prompt is much smaller");
    assert.doesNotMatch(textOf(p2[0]), /أشتري هدية|2026-10-08 12/, "no live data in either system prompt");
    const last = p2[p2.length - 1];
    // Small talk carries the time and a "not shown" line — not the whole task list…
    assert.match(textOf(last), /^<context>[\s\S]*12:05[\s\S]*<\/context>\n\nكيفك؟$/);
    assert.doesNotMatch(textOf(last), /Not shown|Open tasks/, "no tools in this turn → no pointers to them");
    assert.doesNotMatch(textOf(last), /أشتري هدية لأمي/);
    const earlierUser = p2.find((m) => m.role === "user" && textOf(m).includes("هدية لأمي") && !textOf(m).startsWith("<context>"));
    assert.ok(earlierUser, "older user messages are sent as plain text (as they were stored)");
    const stored = await db.message.findMany({ where: { conversationId, role: "USER" } });
    assert.ok(stored.every((m) => !m.content.includes("<context>")), "context is never saved");

    // …while a question about tasks gets them (with short ids).
    const c = scriptedModel([{ text: "عندك مهمة" }]);
    await drain(await runChatTurn({ conversationId, ctx, text: "شو مهامي؟", model: c.model, confirmationMode: "SMART" }));
    assert.match(textOf((c.prompts[0] as P).at(-1)!), /Open tasks:\n- \[\w{6}\] أشتري هدية لأمي/);
    assert.equal(textOf((c.prompts[0] as P)[0]), textOf(p1[0]), "agenda turns share one system prompt (a new task or another time doesn't change it)");
  });

  test("'يوم الأحد عندي موعد الساعة 2 العصر عند الدكتور' → event created by AI + messages saved", async () => {
    const ctx = await newUser("a@ai.com");
    const { model, prompts } = scriptedModel([
      { tool: "create_event", input: { title: "موعد عند الدكتور", date: "2026-10-11", time: "14:00" } },
      { text: "✅ ضفت موعد الدكتور يوم الأحد 11/10 الساعة 2:00 م" },
    ]);
    await drain(await runChatTurn({ conversationId: await convId(ctx.userId), ctx, text: "يوم الأحد عندي موعد الساعة 2 العصر عند الدكتور", model, confirmationMode: "SMART" }));

    const ev = await db.event.findFirstOrThrow({ where: { userId: ctx.userId } });
    assert.equal(ev.title, "موعد عند الدكتور");
    assert.equal(ev.startAt.toISOString(), "2026-10-11T11:00:00.000Z");
    assert.equal(ev.source, "AI_CHAT");
    const act = await db.activity.findFirstOrThrow({ where: { entityId: ev.id } });
    assert.equal(act.actor, "AI");

    const msgs = await db.message.findMany({ where: { userId: ctx.userId }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(msgs.map((m) => m.role), ["USER", "ASSISTANT"]);
    assert.match(msgs[1].content, /الأحد/);
    // the system prompt carried the calendar so the model can resolve "الأحد"
    assert.match(JSON.stringify(prompts[0]), /2026-10-11 الأحد/);
  });

  test("delete is parked as a PendingAction; only approval executes it", async () => {
    const ctx = await newUser("b@ai.com");
    const ev = await db.event.create({
      data: { userId: ctx.userId, title: "محاضرة", startAt: new Date("2026-10-09T07:00:00Z"), endAt: new Date("2026-10-09T08:00:00Z"), timezone: "Asia/Amman" },
    });
    const { model } = scriptedModel([{ tool: "delete_event", input: { event_id: ev.id } }, { text: "طلعلك زر تأكيد 👇" }]);
    await drain(await runChatTurn({ conversationId: await convId(ctx.userId), ctx, text: "احذف محاضرة بكرا", model, confirmationMode: "MINIMAL" }));

    assert.equal((await db.event.findUniqueOrThrow({ where: { id: ev.id } })).deletedAt, null, "not deleted yet");
    const pa = await db.pendingAction.findFirstOrThrow({ where: { userId: ctx.userId } });
    assert.equal(pa.status, "AWAITING_CONFIRMATION");

    const r = await decidePendingAction(ctx, pa.id, true);
    assert.equal(r.status, "EXECUTED");
    assert.ok((await db.event.findUniqueOrThrow({ where: { id: ev.id } })).deletedAt);
    // can't be executed twice
    assert.equal((await decidePendingAction(ctx, pa.id, true)).text, null);
  });

  test("another user can't approve my pending action", async () => {
    const owner = await newUser("c@ai.com");
    const intruder = await newUser("d@ai.com");
    const conv = await db.conversation.create({ data: { userId: owner.userId } });
    const pa = await db.pendingAction.create({
      data: { userId: owner.userId, conversationId: conv.id, toolName: "delete_task", args: { id: "x" }, summary: "x", expiresAt: new Date("2030-01-01") },
    });
    await assert.rejects(decidePendingAction(intruder, pa.id, true));
    assert.equal((await db.pendingAction.findUniqueOrThrow({ where: { id: pa.id } })).status, "AWAITING_CONFIRMATION");
  });

  test("ALWAYS_ASK mode: even a create waits for confirmation", async () => {
    const ctx = await newUser("e@ai.com");
    const { model } = scriptedModel([{ tool: "create_task", input: { title: "اشتري هدية لأمي", due_date: "2026-10-09" } }, { text: "أكّد 👇" }]);
    await drain(await runChatTurn({ conversationId: await convId(ctx.userId), ctx, text: "بكرا لازم أشتري هدية لأمي", model, confirmationMode: "ALWAYS_ASK" }));
    assert.equal(await db.task.count({ where: { userId: ctx.userId } }), 0);
    const pa = await db.pendingAction.findFirstOrThrow({ where: { userId: ctx.userId } });
    await decidePendingAction(ctx, pa.id, true);
    const t = await db.task.findFirstOrThrow({ where: { userId: ctx.userId } });
    assert.equal(t.dueAt?.toISOString(), "2026-10-09T20:59:59.999Z");
  });

  test("duplicate event is detected instead of created twice", async () => {
    const ctx = await newUser("f@ai.com");
    const say = { tool: "create_event", input: { title: "موعد عند الدكتور", date: "2026-10-11", time: "14:00" } };
    await drain(await runChatTurn({ conversationId: await convId(ctx.userId), ctx, text: "ضيفلي موعد عند الدكتور يوم الأحد الساعة 2", model: scriptedModel([say, { text: "ok" }]).model, confirmationMode: "SMART" }));
    await drain(await runChatTurn({ conversationId: await convId(ctx.userId), ctx, text: "ضيفلي موعد عند الدكتور يوم الأحد الساعة 2 كمان مرة", model: scriptedModel([say, { text: "موجود" }]).model, confirmationMode: "SMART" }));
    assert.equal(await db.event.count({ where: { userId: ctx.userId } }), 1);
    const last = await db.message.findFirstOrThrow({ where: { userId: ctx.userId, role: "ASSISTANT" }, orderBy: { createdAt: "desc" } });
    assert.match(JSON.stringify(last.parts), /possible_duplicate/);
  });

  test("history comes from the DB: second turn sees the first", async () => {
    const ctx = await newUser("g@ai.com");
    await drain(await runChatTurn({ conversationId: await convId(ctx.userId), ctx, text: "مرحبا", model: scriptedModel([{ text: "أهلين" }]).model, confirmationMode: "SMART" }));
    const second = scriptedModel([{ text: "تمام" }]);
    await drain(await runChatTurn({ conversationId: await convId(ctx.userId), ctx, text: "كيفك", model: second.model, confirmationMode: "SMART" }));
    const p = JSON.stringify(second.prompts[0]);
    assert.match(p, /مرحبا/);
    assert.match(p, /أهلين/);
  });
});

describe("multiple chats + follow-up replies", () => {
  test("can't post into another user's conversation", async () => {
    const owner = await newUser("h@ai.com");
    const intruder = await newUser("i@ai.com");
    const conv = await convId(owner.userId);
    await assert.rejects(
      runChatTurn({ ctx: intruder, text: "hi", conversationId: conv, model: scriptedModel([{ text: "x" }]).model, confirmationMode: "SMART" }),
    );
  });

  test("first message titles the chat", async () => {
    const ctx = await newUser("j@ai.com");
    const id = await convId(ctx.userId);
    await drain(await runChatTurn({ ctx, text: "خطة الدراسة لامتحان الفيزياء", conversationId: id, model: scriptedModel([{ text: "تمام" }]).model, confirmationMode: "SMART" }));
    assert.equal((await db.conversation.findUniqueOrThrow({ where: { id } })).title, "خطة الدراسة لامتحان الفيزياء");
  });

  test("'تغير، صار الساعة 4' after Oplex asked → event moved, question resolved, reminders re-planned", async () => {
    const ctx = await newUser("k@ai.com");
    const events = await import("@/server/services/event.service");
    const { processDueFollowUps, awaitingFollowUps } = await import("@/server/followups/dispatcher");
    const created = await events.createEvent({ ...ctx, now: new Date("2026-10-07T15:00:00Z") }, { title: "موعد الدكتور", start: { date: "2026-10-11", time: "14:00" } });
    await processDueFollowUps(new Date("2026-10-08T11:00:30Z"), "t", ctx.userId); // Thu: "still on?"
    const [question] = await awaitingFollowUps(ctx.userId);
    assert.ok(question);

    const { model, prompts } = scriptedModel([
      { tool: "update_event", input: { event_id: created.id, time: "16:00" } },
      { tool: "resolve_follow_up", input: { follow_up_id: question.id, outcome: "rescheduled" } },
      { text: "✅ عدّلت الموعد للساعة 4:00 م" },
    ]);
    await drain(await runChatTurn({ ctx, text: "تغير، صار الساعة 4", conversationId: await convId(ctx.userId), model, confirmationMode: "SMART" }));

    assert.match(JSON.stringify(prompts[0]), new RegExp(`follow_up_id=${question.id.slice(-6)}`)); // model saw the open question
    const ev = await db.event.findUniqueOrThrow({ where: { id: created.id } });
    assert.equal(ev.startAt.toISOString(), "2026-10-11T13:00:00.000Z");
    assert.equal((await db.followUp.findUniqueOrThrow({ where: { id: question.id } })).status, "RESOLVED");
    const pending = await db.followUp.findMany({ where: { eventId: ev.id, status: "PENDING" } });
    assert.ok(pending.length >= 2 && pending.every((f) => f.sourceVersion === 2));
  });
});

describe("memory with consent", () => {
  test("auto-memory OFF: 'أنا بدرس بالليل' → consent card; saved only after approval; then shows in the prompt", async () => {
    const ctx = await newUser("m1@ai.com");
    await db.userPreference.upsert({ where: { userId: ctx.userId }, create: { userId: ctx.userId, timezone: "Asia/Amman", autoMemory: false }, update: { autoMemory: false } });
    const say = { tool: "remember", input: { content: "بيدرس عادةً بالليل", category: "ROUTINE", reason: "لاقتراح أوقات الدراسة", user_explicitly_asked: false } };
    await drain(await runChatTurn({ ctx, text: "أنا عادةً بدرس بالليل", conversationId: await convId(ctx.userId), model: scriptedModel([say, { text: "👇" }]).model, confirmationMode: "MINIMAL" }));
    assert.equal(await db.memory.count({ where: { userId: ctx.userId } }), 0, "nothing saved without consent");
    const pa = await db.pendingAction.findFirstOrThrow({ where: { userId: ctx.userId, toolName: "save_memory" } });
    await decidePendingAction(ctx, pa.id, true);
    assert.equal((await db.memory.findFirstOrThrow({ where: { userId: ctx.userId } })).status, "ACTIVE");

    const next = scriptedModel([{ text: "تمام" }]);
    await drain(await runChatTurn({ ctx, text: "احجزلي وقت دراسة", conversationId: await convId(ctx.userId), model: next.model, confirmationMode: "MINIMAL" }));
    assert.match(JSON.stringify(next.prompts[0]), /بيدرس عادةً بالليل/);
  });

  test("auto-memory ON (default): remember saves directly, no card", async () => {
    const ctx = await newUser("m3@ai.com");
    const say = { tool: "remember", input: { content: "بيحب الشاي بالنعنع", category: "PREFERENCE", reason: "للاقتراحات", user_explicitly_asked: false } };
    await drain(await runChatTurn({ ctx, text: "تذكّر إني بحب الشاي بالنعنع", conversationId: await convId(ctx.userId), model: scriptedModel([say, { text: "حلو" }]).model, confirmationMode: "MINIMAL" }));
    assert.equal(await db.memory.count({ where: { userId: ctx.userId, status: "ACTIVE" } }), 1);
    assert.equal(await db.pendingAction.count({ where: { userId: ctx.userId } }), 0);
  });

  test("explicit 'تذكّر إنو…' saves directly", async () => {
    const ctx = await newUser("m2@ai.com");
    const say = { tool: "remember", input: { content: "دوامه بالجامعة من 9 لـ 3", category: "ROUTINE", reason: "للتخطيط", user_explicitly_asked: true } };
    await drain(await runChatTurn({ ctx, text: "تذكّر إنو دوامي بالجامعة من 9 لـ 3", conversationId: await convId(ctx.userId), model: scriptedModel([say, { text: "🧠" }]).model, confirmationMode: "SMART" }));
    assert.equal(await db.memory.count({ where: { userId: ctx.userId, status: "ACTIVE" } }), 1);
  });
});

describe("self-check", () => {
  test("claims 'ضفتلك' without calling a tool → one corrective pass actually creates it", async () => {
    const ctx = await newUser("s1@ai.com");
    const { model, prompts } = scriptedModel([
      { text: "تمام ضفتلك موعد الأسنان ✅" }, // lie: no tool call
      { tool: "create_event", input: { title: "موعد الأسنان", date: "2026-10-09", time: "10:00" } },
      { text: "هلق انضاف 👍" },
    ]);
    await drain(await runChatTurn({ ctx, text: "بكرا عندي موعد اسنان الساعة 10", conversationId: await convId(ctx.userId), model, confirmationMode: "SMART" }));
    assert.equal(await db.event.count({ where: { userId: ctx.userId, title: "موعد الأسنان" } }), 1);
    assert.match(JSON.stringify(prompts[1]), /did NOT call any tool/);
    const msgs = await db.message.findMany({ where: { userId: ctx.userId, role: "ASSISTANT" } });
    assert.equal(msgs.length, 1, "still ONE assistant message");
  });

  test("empty reply → retried once and answered", async () => {
    const ctx = await newUser("s2@ai.com");
    const { model } = scriptedModel([{ text: "" }, { text: "أهلين! كيف بقدر ساعدك؟" }]);
    await drain(await runChatTurn({ ctx, text: "مرحبا", conversationId: await convId(ctx.userId), model, confirmationMode: "SMART" }));
    const msg = await db.message.findFirstOrThrow({ where: { userId: ctx.userId, role: "ASSISTANT" } });
    assert.match(msg.content, /أهلين/);
  });

  test("tools ran but the model wrote nothing → a short closing line, never silence", async () => {
    const ctx = await newUser("s3@ai.com");
    const { model } = scriptedModel([{ tool: "create_task", input: { title: "اشتري خبز", due_date: "2026-10-09" } }, { text: "" }]);
    await drain(await runChatTurn({ ctx, text: "بكرا لازم أشتري خبز", conversationId: await convId(ctx.userId), model, confirmationMode: "SMART" }));
    const msg = await db.message.findFirstOrThrow({ where: { userId: ctx.userId, role: "ASSISTANT" } });
    assert.match(msg.content, /تمام/);
    assert.equal(await db.task.count({ where: { userId: ctx.userId } }), 1);
  });
});
