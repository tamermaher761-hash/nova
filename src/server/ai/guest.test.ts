import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { simulateReadableStream, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };

describe("the guest cookie", () => {
  test("counts messages, can't be edited upward or downward, and a missing/garbled one is zero", async () => {
    const { guestCookie, readGuestUsed, GUEST_COOKIE } = await import("@/server/guest/limit");
    const set = guestCookie(3, false);
    const value = set.split(";")[0]; // nova_guest=3.<sig>
    assert.equal(readGuestUsed(value), 3);
    assert.equal(readGuestUsed(`other=1; ${value}`), 3);
    assert.match(set, /HttpOnly/);
    assert.match(guestCookie(1, true), /Secure/);
    assert.equal(readGuestUsed(value.replace("=3.", "=1.")), 0, "a forged count is rejected");
    assert.equal(readGuestUsed(`${GUEST_COOKIE}=99.nope`), 0);
    assert.equal(readGuestUsed(""), 0);
    assert.equal(readGuestUsed(null), 0);
  });
});

describe("the plain AI for guests", () => {
  test("it knows it is a guest chat: no calendar, an account unlocks it", async () => {
    const { GUEST_SYSTEM, guestSystemFor } = await import("./guest");
    assert.match(GUEST_SYSTEM, /free account/);
    assert.match(GUEST_SYSTEM, /can NOT see or change anyone's calendar/);
    assert.doesNotMatch(GUEST_SYSTEM, /create_event|create_task|Agenda rules/);
    // modes still apply: math, a hard moment, a deep question
    assert.match(guestSystemFor("حل المعادلة 2x + 3 = 11").system, /MATH MODE/);
    assert.match(guestSystemFor("صاحبتي تركتني").system, /HARD MOMENT/);
    assert.match(guestSystemFor("قارنلي بين React و Vue لمشروع صغير").system, /DEEP THINKING/);
    assert.equal(guestSystemFor("مرحبا").system, GUEST_SYSTEM);
  });

  test("a guest turn streams an answer and sends NO tools", async () => {
    const { runGuestTurn } = await import("./guest");
    const seen: { tools: number; system: string }[] = [];
    const model = new MockLanguageModelV4({
      doStream: async (o) => {
        seen.push({ tools: (o.tools ?? []).length, system: JSON.stringify(o.prompt[0]) });
        const chunks: LanguageModelV4StreamPart[] = [
          { type: "text-start", id: "t" },
          { type: "text-delta", id: "t", delta: "أهلين!" },
          { type: "text-end", id: "t" },
          { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
        ];
        return { stream: simulateReadableStream({ chunks }) };
      },
    });
    const messages: UIMessage[] = [{ id: "1", role: "user", parts: [{ type: "text", text: "ضيفلي موعد دكتور بكرا" }] }];
    const res = await runGuestTurn({ messages, model, headers: { "Set-Cookie": "x=1" }, onError: () => "err" });
    const body = await res.text();
    assert.match(body, /أهلين/);
    assert.equal(res.headers.get("set-cookie"), "x=1");
    assert.equal(seen[0].tools, 0);
    assert.match(seen[0].system, /free account/);
  });
});
