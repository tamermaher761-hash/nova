import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { APICallError, simulateReadableStream, streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-000";
process.env.DATABASE_URL ??= "file:./unused.db";

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };
const rateLimited = (id: string) =>
  new MockLanguageModelV4({
    modelId: id,
    doStream: async () => {
      throw new APICallError({ message: "Rate limit reached (TPM)", url: "x", requestBodyValues: {}, statusCode: 429, isRetryable: true });
    },
  });
const answers = (id: string, text: string, seen: unknown[]) =>
  new MockLanguageModelV4({
    modelId: id,
    doStream: async (o) => {
      seen.push(o);
      return {
        stream: simulateReadableStream({
          chunks: [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: text }, { type: "text-end", id: "t" }, { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage }] as never[],
        }),
      };
    },
  });

describe("model fallback", () => {
  test("a rate-limited main model hands the turn to the next one (and strips what it can't take)", async () => {
    const { withFallback } = await import("./model");
    const seen: { tools?: { type: string }[]; providerOptions?: { groq?: Record<string, unknown> } }[] = [];
    const model = withFallback([rateLimited("openai/gpt-oss-120b"), answers("qwen/qwen3.8-27b", "أهلين!", seen)]);
    const r = streamText({
      model,
      prompt: "مرحبا",
      maxRetries: 0,
      providerOptions: { groq: { reasoningEffort: "low", user: "x" } },
    });
    assert.equal(await r.text, "أهلين!");
    assert.equal(seen[0].providerOptions?.groq?.reasoningEffort, undefined, "qwen can't take gpt-oss reasoningEffort");
    assert.equal(seen[0].providerOptions?.groq?.user, "x");
  });

  test("a retired / unavailable model is skipped (and remembered as gone)", async () => {
    const { withFallback } = await import("./model");
    let calls = 0;
    const gone = new MockLanguageModelV4({
      modelId: "llama-3.3-70b-versatile",
      doStream: async () => {
        calls++;
        throw new APICallError({ message: "does not exist", url: "x", requestBodyValues: {}, statusCode: 404, responseBody: '{"error":{"code":"model_not_found"}}' });
      },
    });
    const model = withFallback([rateLimited("openai/gpt-oss-120b"), gone, answers("openai/gpt-oss-20b", "تمام", [])]);
    assert.equal(await streamText({ model, prompt: "x", maxRetries: 0 }).text, "تمام");
    assert.equal(await streamText({ model, prompt: "y", maxRetries: 0 }).text, "تمام");
    assert.equal(calls, 1, "a gone model is not called again");
  });

  test("non-rate-limit errors are not hidden", async () => {
    const { withFallback } = await import("./model");
    const broken = new MockLanguageModelV4({
      doStream: async () => {
        throw new APICallError({ message: "bad key", url: "x", requestBodyValues: {}, statusCode: 401 });
      },
    });
    const model = withFallback([broken, answers("b", "no", [])]);
    const r = streamText({ model, prompt: "x", maxRetries: 0, onError: () => {} });
    await assert.rejects(r.text as Promise<string>);
  });
});

describe("why a request was refused", () => {
  test("when every model is limited, the first (daily) reason and its wait time are kept for the chat message", async () => {
    const { withFallback, recentLimit } = await import("./model");
    const limited = (id: string, message: string, statusCode: number) =>
      new MockLanguageModelV4({
        modelId: id,
        doStream: async () => {
          throw new APICallError({ message, url: "x", requestBodyValues: {}, statusCode, isRetryable: false });
        },
      });
    const model = withFallback([
      limited("openai/gpt-oss-120b", "Rate limit reached on tokens per day (TPD): Limit 200000, Used 195137. Please try again in 16m3.36s.", 429),
      limited("qwen/qwen3.8-27b", "Request too large on input tokens per minute (ITPM): Limit 7000, Requested 8794", 413),
    ]);
    await assert.rejects(async () => (await streamText({ model, prompt: "hi", maxRetries: 0 }).text));
    const n = recentLimit();
    assert.equal(n?.kind, "day");
    assert.equal(n?.model, "openai/gpt-oss-120b");
    assert.ok(n!.waitMs! > 15 * 60_000 && n!.waitMs! < 17 * 60_000, `${n?.waitMs}`);
  });
});
