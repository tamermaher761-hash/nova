import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { setupTestDatabase } from "@/test/db";
import { detectStudy, imageKinds, modeInstructions } from "./context-select";
import { prepMath } from "@/components/chat/math";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let runChatTurn: typeof import("./agent").runChatTurn;
let store: typeof import("@/server/uploads/store");

const NOW = new Date("2026-10-08T09:00:00Z");
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };

/** A real (tiny) PNG, so the byte-sniffing accepts it. */
function png(): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let r = 0xffffffff;
    for (const x of b) r = crcTable[(r ^ x) & 255] ^ (r >>> 8);
    return (r ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((2 * 3 + 1) * 2);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

function chatModel(text: string) {
  const prompts: unknown[] = [];
  const options: unknown[] = [];
  const model = new MockLanguageModelV4({
    doStream: async (o) => {
      prompts.push(o.prompt);
      options.push(o.providerOptions);
      const chunks: LanguageModelV4StreamPart[] = [
        { type: "text-start", id: "t" },
        { type: "text-delta", id: "t", delta: text },
        { type: "text-end", id: "t" },
        { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
      ];
      return { stream: simulateReadableStream({ chunks }) };
    },
  });
  return { model, prompts, options };
}

/** Vision mock: answers each photo with the next canned transcription; records every request. */
function visionModel(...answers: string[]) {
  let i = 0;
  const requests: unknown[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (o) => {
      requests.push(o.prompt);
      return { content: [{ type: "text", text: answers[Math.min(i++, answers.length - 1)] }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] };
    },
  });
  return { model, requests };
}

before(async () => {
  ({ db } = await import("@/server/db/client"));
  ({ runChatTurn } = await import("./agent"));
  store = await import("@/server/uploads/store");
});

async function newUser(email: string) {
  const u = await db.user.create({ data: { name: "Maher", email } });
  return { userId: u.id, timezone: "Asia/Amman", actor: "USER" as const, now: NOW, name: "Maher" };
}
const convId = async (userId: string) => (await (await import("@/server/services/conversation.service")).getMainConversation(userId)).id;
const drain = async (res: Response) => {
  await res.text();
  await new Promise((r) => setTimeout(r, 80));
};

describe("math & teacher modes (instructions ride on the dynamic context only)", () => {
  test("detects equations and lessons, not small talk", () => {
    for (const t of ["حل المعادلة 2x + 3 = 7", "solve x^2 - 5x + 6 = 0", "احسب مشتقة sin(x) * x^2", "اوجد قيمة x إذا 3x = 12", "بسّط (a+b)^2 - 2ab", "2x+3=7"]) assert.equal(detectStudy(t).math, true, t);
    for (const t of ["اشرحلي درس الخلية بالأحياء", "explain photosynthesis to me please", "فهمني قانون نيوتن الثاني"]) assert.equal(detectStudy(t).lesson, true, t);
    for (const t of ["مرحبا", "تمام", "شو عندي بكرا؟", "حل مشكلة الإنترنت عندي", "ضيفلي موعد الساعة 5", "كيفك اليوم"]) {
      const s = detectStudy(t);
      assert.deepEqual([s.math, s.lesson], [false, false], t);
    }
  });

  test("photos add the rules that fit what was read (a cat photo needs no math rules)", () => {
    const none = { math: false, lesson: false };
    assert.equal(modeInstructions(none).length, 0);
    const cat = imageKinds(["Photo of a grey cat on a sofa, window behind."]);
    const catRules = modeInstructions(none, cat).join("\n");
    assert.match(catRules, /PHOTOS/);
    assert.doesNotMatch(catRules, /MATH MODE|TEACHER MODE/);
    const maths = imageKinds(["Handwritten page. 1) Solve $2x+3=7$  2) $x^2-4=0$"]);
    assert.match(modeInstructions(none, maths).join("\n"), /MATH MODE/);
  });

  test("model-written math in every common notation becomes KaTeX input; prices stay text", () => {
    assert.equal(prepMath("الناتج \\(x^2+1\\) هون"), "الناتج $$x^2+1$$ هون");
    assert.equal(prepMath("الناتج $x=5$ هون"), "الناتج $$x=5$$ هون");
    assert.match(prepMath("\\[ \\frac{a}{b} \\]"), /\$\$\n\\frac\{a\}\{b\}\n\$\$/);
    assert.equal(prepMath("بدي 5$ وبعدين 10$ بس"), "بدي 5$ وبعدين 10$ بس");
  });

  test("Arabic words inside a formula are moved out of it (KaTeX can't measure Arabic glyphs)", () => {
    assert.equal(prepMath("النتيجة: \\(\\displaystyle x = 2 \\;\\text{ أو }\\; x = 3\\)"), "النتيجة: $$\\displaystyle x = 2$$ أو $$x = 3$$");
    const display = prepMath("\\[ x = 2 \\text{ لأن } y = 1 \\]");
    for (const block of display.split("$$").filter((_, i) => i % 2 === 1)) assert.doesNotMatch(block, /[؀-ۿ]/, "no Arabic left inside a formula");
    assert.match(display, /لأن/);
    assert.equal(prepMath("\\(x^2\\)"), "$$x^2$$");
  });
});

describe("photos", () => {
  test("uploads accept only real images and only the owner can read them", async () => {
    const a = await newUser("ph-a@t.com");
    const b = await newUser("ph-b@t.com");
    await assert.rejects(() => store.saveImage(a.userId, Buffer.from("<html>not an image</html>............")));
    const { id, mediaType } = await store.saveImage(a.userId, png());
    assert.equal(mediaType, "image/png");
    assert.ok(await store.readImage(a.userId, id));
    assert.equal(await store.readImage(b.userId, id), null, "another user can't read it");
    assert.equal(await store.readImage(a.userId, "../../etc/passwd"), null, "ids are validated");
  });

  test("3 photos → each is read once; the answer model gets the transcriptions (never pixels) + math rules + high effort", async () => {
    const ctx = await newUser("ph-c@t.com");
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await store.saveImage(ctx.userId, png())).id);
    const eyes = visionModel("Handwritten. 1) Solve $2x+3=7$", "Textbook page about photosynthesis.", "Photo of a red car.");
    const chat = chatModel("الحل: x = 2");
    const conversationId = await convId(ctx.userId);
    await drain(await runChatTurn({ ctx, conversationId, text: "حل لي هدول", imageIds: ids, model: chat.model, vision: { model: eyes.model }, providerOptions: { groq: { reasoningEffort: "low" } } as never, confirmationMode: "SMART" }));

    assert.equal(eyes.requests.length, 3, "one request per photo (the vision model accepts ≤ 3 images per call)");
    const sent = JSON.stringify(chat.prompts[0]);
    assert.match(sent, /\[صورة 1\] Handwritten\. 1\) Solve/);
    assert.match(sent, /\[صورة 2\] Textbook page/);
    assert.match(sent, /\[صورة 3\] Photo of a red car/);
    assert.match(sent, /MATH MODE/);
    assert.doesNotMatch(sent, /"type":"file"|image\/png/, "no pixels reach the answer model");
    assert.deepEqual(chat.options[0], { groq: { reasoningEffort: "high" } });

    // Stored: the photos as file parts (shown in the chat), with what was read kept alongside.
    const stored = await db.message.findFirstOrThrow({ where: { conversationId, role: "USER" } });
    const parts = stored.parts as { type: string; url?: string; providerMetadata?: { nova?: { analysis?: string } } }[];
    const files = parts.filter((p) => p.type === "file");
    assert.equal(files.length, 3);
    assert.match(files[0].providerMetadata!.nova!.analysis!, /Solve/);
    assert.match(files[0].url!, /^\/api\/uploads\/[a-f0-9]{24}$/);

    // A follow-up works from the saved transcription — no new reading, no pixels.
    const eyes2 = visionModel("should not be called");
    const chat2 = chatModel("الخطأ بالسطر الثاني");
    await drain(await runChatTurn({ ctx, conversationId, text: "وين الغلط بالصورة الأولى؟", model: chat2.model, vision: { model: eyes2.model }, confirmationMode: "SMART" }));
    assert.equal(eyes2.requests.length, 0);
    const sent2 = JSON.stringify(chat2.prompts[0]);
    assert.match(sent2, /\[صورة 1\] Handwritten/);
    assert.doesNotMatch(sent2, /"type":"file"/);
  });

  test("20 photos are all read (3 at a time); one failure doesn't sink the message; a 21st is ignored", async () => {
    const ctx = await newUser("ph-d@t.com");
    const ids: string[] = [];
    for (let i = 0; i < 21; i++) ids.push((await store.saveImage(ctx.userId, png())).id);
    let n = 0;
    let active = 0;
    let peak = 0;
    const eyes = new MockLanguageModelV4({
      doGenerate: async () => {
        const mine = ++n;
        peak = Math.max(peak, ++active);
        await new Promise((r) => setTimeout(r, 10));
        active--;
        if (mine === 7) throw new Error("boom");
        return { content: [{ type: "text", text: `content of photo call ${mine}` }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] };
      },
    });
    const chat = chatModel("تمام");
    await drain(await runChatTurn({ ctx, conversationId: await convId(ctx.userId), text: "حللهم كلهم", imageIds: ids, model: chat.model, vision: { model: eyes }, confirmationMode: "SMART" }));
    assert.equal(n, 20, "exactly 20 are read");
    assert.ok(peak <= 3, `parallelism ${peak}`);
    const sent = JSON.stringify(chat.prompts[0]);
    assert.match(sent, /Photos sent with this message \(20\)/);
    assert.match(sent, /\[صورة 20\]/);
    assert.match(sent, /ما قدرت أقرأها/, "the failed one is reported as unreadable");
  });

  test("normal chat is unchanged: no photos → no vision call, no study rules, default effort", async () => {
    const ctx = await newUser("ph-e@t.com");
    const eyes = visionModel("x");
    const chat = chatModel("أهلين");
    await drain(await runChatTurn({ ctx, conversationId: await convId(ctx.userId), text: "مرحبا", model: chat.model, vision: { model: eyes.model }, providerOptions: { groq: { reasoningEffort: "low" } } as never, confirmationMode: "SMART" }));
    assert.equal(eyes.requests.length, 0);
    assert.doesNotMatch(JSON.stringify(chat.prompts[0]), /MATH MODE|TEACHER MODE|PHOTOS/);
    assert.deepEqual(chat.options[0], { groq: { reasoningEffort: "low" } });
  });
});

describe("regenerate and edit", () => {
  test("regenerate answers the same message again: old reply replaced, photos not re-read, no duplicate user message", async () => {
    const ctx = await newUser("rg-a@t.com");
    const ids = [(await store.saveImage(ctx.userId, png())).id, (await store.saveImage(ctx.userId, png())).id];
    const conversationId = await convId(ctx.userId);
    const eyes = visionModel("Worksheet: 1) 2x+3=7", "A red car");
    await drain(await runChatTurn({ ctx, conversationId, text: "حل لي", imageIds: ids, model: chatModel("الجواب الأول").model, vision: { model: eyes.model }, confirmationMode: "SMART" }));
    assert.equal(eyes.requests.length, 2);

    const again = chatModel("الجواب الثاني");
    const eyes2 = visionModel("must not be called");
    await drain(await runChatTurn({ ctx, conversationId, text: "", regenerate: true, model: again.model, vision: { model: eyes2.model }, confirmationMode: "SMART" }));
    assert.equal(eyes2.requests.length, 0, "photos were already read");
    const sent = JSON.stringify(again.prompts[0]);
    assert.match(sent, /حل لي/);
    assert.match(sent, /\[صورة 1\] Worksheet/);
    const rows = await db.message.findMany({ where: { conversationId }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(rows.map((r) => r.role), ["USER", "ASSISTANT"]);
    assert.match(rows[1].content, /الجواب الثاني/);
    assert.ok(!(rows[1].content as string).includes("الأول"));
    assert.equal(JSON.stringify(rows[0].parts).includes("Worksheet"), true, "the user's message keeps what was read");
  });

  test("edit replaces the user's last message and Oplex's reply to it; earlier messages stay", async () => {
    const ctx = await newUser("rg-b@t.com");
    const conversationId = await convId(ctx.userId);
    await drain(await runChatTurn({ ctx, conversationId, text: "مرحبا", model: chatModel("أهلين").model, confirmationMode: "SMART" }));
    await drain(await runChatTurn({ ctx, conversationId, text: "حل 2x = 10", model: chatModel("x = 5").model, confirmationMode: "SMART" }));
    const edited = chatModel("x = 6");
    await drain(await runChatTurn({ ctx, conversationId, text: "حل 2x = 12", editLast: true, model: edited.model, confirmationMode: "SMART" }));
    const rows = await db.message.findMany({ where: { conversationId }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(rows.map((r) => [r.role, r.content]), [["USER", "مرحبا"], ["ASSISTANT", "أهلين"], ["USER", "حل 2x = 12"], ["ASSISTANT", "x = 6"]]);
    assert.doesNotMatch(JSON.stringify(edited.prompts[0]), /2x = 10/);
  });
});
