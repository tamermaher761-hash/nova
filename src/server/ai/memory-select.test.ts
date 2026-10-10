import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { selectMemories, stem, MAX_SELECTED, SEND_ALL } from "./memory-select";

const mem = (i: number, content: string, category = "OTHER") => ({ id: `m${i}`, content, category });
const filler = (n: number, from = 100) => Array.from({ length: n }, (_, i) => mem(from + i, `معلومة عشوائية رقم ${from + i} عن شي ثاني`));

describe("memory selection", () => {
  test("a small memory is sent whole (nothing to save, nothing to risk)", () => {
    const m = filler(SEND_ALL);
    assert.equal(selectMemories(m, "مرحبا").length, SEND_ALL);
  });

  test("a big memory is trimmed to the cap, relevant first", () => {
    const m = [...filler(30), mem(1, "أخوه اسمه سامي ويسكن بإربد", "RELATIONSHIP")];
    const out = selectMemories(m, "شو بدي أجيب لأخوي هدية؟");
    assert.ok(out.length <= MAX_SELECTED);
    assert.ok(out.some((x) => x.id === "m1"), "the brother memory matches 'أخوي' ↔ 'أخوه' by stem");
  });

  test("core categories fill the leftover slots, so identity facts aren't lost on unrelated messages", () => {
    const m = [...filler(30), mem(1, "اسمه ماهر وبشتغل مهندس", "FACT")];
    assert.ok(selectMemories(m, "كيف الطقس؟").some((x) => x.id === "m1"));
  });

  test("asking about memory itself sends the full list (ids needed to forget)", () => {
    const m = filler(30);
    assert.equal(selectMemories(m, "شو بتعرف عني؟").length, 30);
    assert.equal(selectMemories(m, "انسى كل شي").length, 30);
  });

  test("order stays newest-first and stable", () => {
    const m = [...filler(30), mem(1, "بيحب القهوة بالحليب", "PREFERENCE")];
    const out = selectMemories(m, "بدي قهوة");
    const idx = out.map((x) => m.indexOf(x));
    assert.deepEqual(idx, [...idx].sort((a, b) => a - b));
  });

  test("stemmer folds Arabic clitics and letter variants", () => {
    assert.equal(stem("الجامعة"), stem("جامعتي".replace("تي", "ة")));
    assert.equal(stem("أخوي"), stem("اخوه"));
  });
});
