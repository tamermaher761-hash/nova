import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { formulaToWords, isMostlyArabic, nextSpoken, SPEECH_PIECE_MAX, speakable } from "./speech";

describe("reading answers aloud", () => {
  test("formulas become words", () => {
    assert.equal(formulaToWords("x^{2} - 5x + 6 = 0"), "x تربيع ناقص 5x زائد 6 يساوي 0");
    assert.equal(formulaToWords("x = \\frac{-b \\pm \\sqrt{\\Delta}}{2a}"), "x يساوي ناقص b زائد أو ناقص جذر دلتا على 2a");
    assert.equal(formulaToWords("\\boxed{x = 4}"), "x يساوي 4");
    assert.equal(formulaToWords("x = 2 \\Rightarrow y = 1"), "x يساوي 2 إذن y يساوي 1");
  });

  test("markdown, emojis and symbols are not spoken", () => {
    const out = speakable("## التمرين 1\n**النتيجة:** \\(x = 4\\)\n\n- نطرح 3 ✅\n1. نقسم على 2 💡\n[رابط](https://x.com)");
    assert.doesNotMatch(out, /[#*\\✅💡(\]]|https/);
    assert.match(out, /النتيجة: x يساوي 4/);
    assert.match(out, /نطرح 3/);
    assert.match(out, /رابط/);
  });

  test("search citation marks are not read out", () => {
    assert.equal(speakable("العنوان شارع المدينة【1†L50-L66】 وبيفتح الصبح【2†L1-L3】."), "العنوان شارع المدينة وبيفتح الصبح.");
  });
  test("code blocks are skipped", () => {
    assert.equal(speakable("قبل\n```js\nconst a = 1;\n```\nبعد"), "قبل. بعد");
  });
});

describe("cutting an answer that is still being written into pieces to say", () => {
  /** Feeds the text in growing slices, like a stream, and collects everything that was handed to the voice. */
  function stream(full: string, step = 7) {
    const said: string[] = [];
    let from = 0;
    let first = true;
    const pull = (raw: string, final: boolean) => {
      for (let n = nextSpoken(raw, from, final, first); n; n = nextSpoken(raw, from, final, first)) {
        said.push(n.piece);
        from = n.next;
        first = false;
      }
    };
    for (let i = step; i < full.length; i += step) pull(full.slice(0, i), false);
    pull(full, true);
    return said;
  }

  test("nothing is said until a sentence ends; the first piece starts early", () => {
    assert.equal(nextSpoken("أهلا كيف", 0, false, true), null, "no sentence end yet");
    const a = nextSpoken("أهلا فيك يا صاحبي، كيف بقدر أساعدك اليوم؟ وشو بدك", 0, false, true);
    assert.equal(a?.piece, "أهلا فيك يا صاحبي، كيف بقدر أساعدك اليوم؟");
  });
  test("short sentences are joined after the first piece; a decimal point is not a sentence end", () => {
    const t = "بدي أحكيلك. إنه الجو حلو اليوم كثير. الحرارة 3.5 درجات فوق المعدل. وبكرة بيصير أبرد شوي. تمام؟";
    const said = stream(t);
    assert.equal(said.join(""), t, "every character is said exactly once, in order");
    assert.ok(said.every((p) => p.length <= SPEECH_PIECE_MAX));
    assert.ok(said.some((p) => p.includes("3.5 درجات")), "3.5 was not cut in two");
    assert.ok(said.length < 5, "short sentences were joined");
  });
  test("a very long sentence with no full stop is still cut into pieces the voice accepts", () => {
    const t = "كلمة ".repeat(120).trim();
    const said = stream(t);
    assert.equal(said.join("").replace(/\s+/g, " ").trim(), t);
    assert.ok(said.length >= 3 && said.every((p) => p.length <= SPEECH_PIECE_MAX));
  });
  test("when the answer is complete, the last unfinished words are said too; whitespace alone is not", () => {
    assert.equal(nextSpoken("خلصنا", 0, true, false)?.piece, "خلصنا");
    assert.equal(nextSpoken(" \t \n ", 0, true, false), null);
  });
  test("line breaks end a piece (a list read aloud pauses between items)", () => {
    const said = stream(["أول شي هو الطحين", "بعدين البيض وبنخلطهم مع بعض", "وآخر شي بنخبز"].join("\n"), 5);
    assert.equal(said.join("").replaceAll("\n", ""), "أول شي هو الطحينبعدين البيض وبنخلطهم مع بعضوآخر شي بنخبز");
    assert.ok(said.length >= 2);
  });
  test("the voice is chosen by script", () => {
    assert.equal(isMostlyArabic("مرحبا كيفك"), true);
    assert.equal(isMostlyArabic("Hello there"), false);
    assert.equal(isMostlyArabic("اشرحلي كلمة API"), true);
  });
});
