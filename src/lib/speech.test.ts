import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { formulaToWords, speakable } from "./speech";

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

  test("code blocks are skipped", () => {
    assert.equal(speakable("قبل\n```js\nconst a = 1;\n```\nبعد"), "قبل. بعد");
  });
});
