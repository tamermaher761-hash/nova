import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let record: typeof import("@/server/ai/usage").recordLlmCall;
let overview: typeof import("./usage.service").usageOverview;

before(async () => {
  ({ db } = await import("@/server/db/client"));
  ({ recordLlmCall: record } = await import("@/server/ai/usage"));
  ({ usageOverview: overview } = await import("./usage.service"));
});

const u = (input: number, cached: number, out: number) => ({ inputTokens: input, outputTokens: out, totalTokens: input + out, inputTokenDetails: { cacheReadTokens: cached } });

describe("token usage per message", () => {
  test("every request is saved; a message sums its steps and its background learning; users are isolated", async () => {
    const a = await db.user.create({ data: { name: "A", email: "ua@t.com" } });
    const b = await db.user.create({ data: { name: "B", email: "ub@t.com" } });
    record({ userId: a.id, turnId: "t1", kind: "chat", model: "m", step: 1, usage: u(5000, 4500, 40), toolCalls: 1, latencyMs: 300 });
    record({ userId: a.id, turnId: "t1", kind: "chat", model: "m", step: 2, usage: u(5100, 4900, 60), toolCalls: 0, latencyMs: 200 });
    record({ userId: a.id, turnId: "t1", kind: "memory_extraction", model: "s", usage: u(400, 0, 30), latencyMs: 500 });
    record({ userId: a.id, turnId: "t2", kind: "chat", model: "m", step: 1, usage: u(4000, 3800, 20), toolCalls: 0, latencyMs: 250 });
    record({ userId: b.id, turnId: "t3", kind: "chat", model: "m", step: 1, usage: u(9999, 0, 1), toolCalls: 0, latencyMs: 1 });
    await new Promise((r) => setTimeout(r, 300)); // persistence is fire-and-forget

    const o = await overview(a.id, "Asia/Amman");
    assert.equal(o.today.messages, 2);
    assert.equal(o.today.requests, 4);
    assert.equal(o.today.input, 5000 + 5100 + 400 + 4000);
    assert.equal(o.today.cached, 4500 + 4900 + 3800);
    assert.equal(o.today.uncached, 500 + 200 + 400 + 200);
    assert.equal(o.today.output, 40 + 60 + 30 + 20);
    const t1 = o.turns.find((t) => t.turnId === "t1")!;
    assert.deepEqual({ requests: t1.requests, background: t1.background, toolCalls: t1.toolCalls }, { requests: 2, background: 1, toolCalls: 1 });
    assert.ok(!o.turns.some((t) => t.turnId === "t3"), "another user's usage never shows up");
    assert.equal(o.days.length, 14);
    assert.equal(o.days[13].messages, 2);
  });
});
