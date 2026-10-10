import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { simulateReadableStream, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { setupTestDatabase } from "@/test/db";
import { toModelHistory } from "./history";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let runChatTurn: typeof import("./agent").runChatTurn;

const NOW = new Date("2026-10-08T09:00:00Z");
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };

/** Scripted model that records what each request carried (system, tool names, messages). */
function model(steps: ({ tool: string; input: object } | { text: string })[]) {
  let i = 0;
  const requests: { prompt: unknown; tools: string[] }[] = [];
  const m = new MockLanguageModelV4({
    doStream: async (o) => {
      requests.push({ prompt: o.prompt, tools: (o.tools ?? []).map((t) => t.name) });
      const step = steps[Math.min(i++, steps.length - 1)];
      const chunks: LanguageModelV4StreamPart[] =
        "tool" in step
          ? [
              { type: "tool-call", toolCallId: `c${i}`, toolName: step.tool, input: JSON.stringify(step.input) },
              { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage },
            ]
          : [
              { type: "text-start", id: "t" },
              { type: "text-delta", id: "t", delta: step.text },
              { type: "text-end", id: "t" },
              { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
            ];
      return { stream: simulateReadableStream({ chunks }) };
    },
  });
  return { model: m, requests };
}

before(async () => {
  ({ db } = await import("@/server/db/client"));
  ({ runChatTurn } = await import("./agent"));
});

let n = 0;
async function newUser() {
  const u = await db.user.create({ data: { name: "Maher", email: `diet${n++}@t.com` } });
  const { getMainConversation } = await import("@/server/services/conversation.service");
  return { ctx: { userId: u.id, timezone: "Asia/Amman", actor: "USER" as const, now: NOW, name: "Maher" }, conversationId: (await getMainConversation(u.id)).id };
}
const drain = async (res: Response) => {
  await res.text();
  await new Promise((r) => setTimeout(r, 60));
};
const systemOf = (prompt: unknown) => JSON.stringify((prompt as { role: string; content: unknown }[])[0]);

describe("the token diet, end to end", () => {
  test("small talk: the short system prompt, NO tools", async () => {
    const { ctx, conversationId } = await newUser();
    const m = model([{ text: "أهلين" }]);
    await drain(await runChatTurn({ ctx, conversationId, text: "مرحبا كيفك", model: m.model, confirmationMode: "SMART" }));
    assert.deepEqual(m.requests[0].tools, []);
    assert.doesNotMatch(systemOf(m.requests[0].prompt), /Agenda rules/);
  });

  test("an agenda message: the organizer rules and a handful of tools, not all of them", async () => {
    const { ctx, conversationId } = await newUser();
    const m = model([{ tool: "create_task", input: { title: "أشتري خبز" } }, { text: "تمام" }]);
    await drain(await runChatTurn({ ctx, conversationId, text: "ضيفلي مهمة أشتري خبز", model: m.model, confirmationMode: "SMART" }));
    assert.match(systemOf(m.requests[0].prompt), /Agenda rules/);
    assert.ok(m.requests[0].tools.includes("create_task"));
    assert.ok(m.requests[0].tools.length <= 8, `${m.requests[0].tools.length} tools`);
    assert.ok(!m.requests[0].tools.includes("create_goal"));
    assert.equal(await db.task.count({ where: { userId: ctx.userId } }), 1, "the task really was created");
    // the closing line after a successful tool call goes out with NO tools and the short prompt
    assert.deepEqual(m.requests[1].tools, []);
    assert.doesNotMatch(systemOf(m.requests[1].prompt), /Agenda rules/);
  });

  test("a miss is not fatal: claiming an action without a tool retries ONCE with every tool and the full rules", async () => {
    const { ctx, conversationId } = await newUser();
    // «بدي أسافر…» looks like chat → lite/no tools; the model wrongly says it saved something
    const m = model([{ text: "ضفتلك الرحلة بالتقويم" }, { tool: "create_event", input: { title: "رحلة", date: "2026-10-20", time: "10:00" } }, { text: "تمام" }]);
    await drain(await runChatTurn({ ctx, conversationId, text: "بدي أسافر على تركيا", model: m.model, confirmationMode: "SMART" }));
    assert.deepEqual(m.requests[0].tools, []);
    const retry = m.requests[1];
    assert.ok(retry.tools.length >= 25, `${retry.tools.length} tools on the retry`);
    assert.match(systemOf(retry.prompt), /Agenda rules/);
    assert.equal(await db.event.count({ where: { userId: ctx.userId } }), 1, "the event got created on the retry");
  });

  test("a short reply to a tool question keeps the agenda tools (and the history shows the tool as one line)", async () => {
    const { ctx, conversationId } = await newUser();
    const first = model([{ tool: "ask_user", input: { question: "الساعة كم؟", options: [{ label: "10 ص", value: "10:00" }, { label: "2 م", value: "14:00" }] } }, { text: "قلّي الساعة" }]);
    await drain(await runChatTurn({ ctx, conversationId, text: "ضيفلي موعد دكتور بكرا", model: first.model, confirmationMode: "SMART" }));
    const second = model([{ tool: "create_event", input: { title: "دكتور", date: "2026-10-09", time: "10:00" } }, { text: "تمام" }]);
    await drain(await runChatTurn({ ctx, conversationId, text: "10 ص", model: second.model, confirmationMode: "SMART" }));
    assert.ok(second.requests[0].tools.includes("create_event"), "the answer belongs to the previous agenda turn");
    const sent = JSON.stringify(second.requests[0].prompt);
    assert.match(sent, /\[سألتك: الساعة كم؟\]/, "the earlier tool call is one short line");
    assert.doesNotMatch(sent, /"toolName":"ask_user"|tool-call/, "no raw tool JSON in the history");
    assert.equal(await db.event.count({ where: { userId: ctx.userId } }), 1);
  });

  test("it calculated and then wrote nothing: ONE retry asks for the answer, with no tools", async () => {
    const { ctx, conversationId } = await newUser();
    const m = model([{ tool: "calculate", input: { expression: "17.5/100*2480" } }, { text: "" }, { text: "الجواب 434" }]);
    const res = await runChatTurn({ ctx, conversationId, text: "احسبلي 17.5% من 2480", model: m.model, confirmationMode: "SMART" });
    const body = await res.text();
    await new Promise((r) => setTimeout(r, 60));
    assert.ok(m.requests[0].tools.includes("calculate"));
    const retry = m.requests[m.requests.length - 1];
    assert.deepEqual(retry.tools, [], "the retry carries no tools");
    assert.match(JSON.stringify(retry.prompt), /Write the full answer/);
    assert.match(body, /الجواب[\s\S]*434/);
  });

  test("AI_TOOLS=all would restore the full set (the switch exists and is documented)", async () => {
    const { env } = await import("@/lib/env");
    assert.ok(["smart", "all"].includes(env.AI_TOOLS));
  });
});

describe("history sent to the model", () => {
  const text = (role: "user" | "assistant", t: string, id = Math.random().toString()): UIMessage => ({ id, role, parts: [{ type: "text", text: t }] });

  test("only the last few messages; older long answers are cut, the latest answer stays whole", () => {
    const long = "كلام ".repeat(400);
    const h = [text("user", "سؤال 1"), text("assistant", long), text("user", "سؤال 2"), text("assistant", long), text("user", "سؤال 3"), text("assistant", long)];
    const out = toModelHistory(h, 4);
    assert.equal(out.length, 4);
    const assistants = out.filter((m) => m.role === "assistant").map((m) => (m.parts[0] as { text: string }).text);
    assert.ok(assistants[0].length < 700 && assistants[0].endsWith("…"), "older answer is shortened");
    assert.equal(assistants[1], long, "the latest answer is complete");
  });

  test("tool calls become one-line notes; unfinished calls disappear", () => {
    const h: UIMessage[] = [
      text("user", "ضيفلي مهمة"),
      { id: "a", role: "assistant", parts: [{ type: "tool-create_task", toolCallId: "1", state: "output-available", input: { title: "x" }, output: { status: "done", message: "أضفت مهمة: خبز", card: { kind: "task" } } } as never, { type: "text", text: "تمام" }] },
      { id: "b", role: "assistant", parts: [{ type: "tool-create_event", toolCallId: "2", state: "input-available", input: {} } as never] },
    ];
    const out = toModelHistory(h, 8);
    assert.equal(out.length, 2);
    assert.equal((out[1].parts[0] as { text: string }).text, "[✓ أضفت مهمة: خبز]\nتمام");
  });
});
