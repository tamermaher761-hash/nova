import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { detectStudy, modeInstructions } from "./context-select";
import { planTurn } from "./tool-router";

const now = DateTime.fromISO("2026-10-13T12:00", { zone: "Asia/Amman" });
const plan = (text: string) => planTurn(text, "", { now, available: ["browser_search", "find_nearby", "get_weather"], awaitingFollowUp: false, autoMemory: true, locationHistory: true, previousUsedTools: false, hasPhotos: false, study: detectStudy(text) });

describe("real businesses and people are searched, not remembered", () => {
  test("a named business, or a question about its details, switches on search and the entity rules", () => {
    for (const t of ["شو مطعم كلاج عمر", "حلويات كلاج عمر", "وين عنوان مطعم هاشم", "كم ثروتهم", "ساعات العمل تاعت كافيه روستري", "مين هو احمد الشقيري", "what are the opening hours of Hashem restaurant"]) {
      const s = detectStudy(t);
      assert.ok(s.entity && s.live, t);
      assert.ok(plan(t).tools.includes("browser_search"), `${t} → search tool`);
      const text = modeInstructions(s).join("\n");
      assert.match(text, /NAMED REAL-WORLD THING/, t);
      assert.match(text, /LIVE FACTS/, t);
    }
  });
  test("everyday talk, nearby places, math and your own life do not search", () => {
    for (const t of ["مرحبا كيفك", "اشرحلي قانون نيوتن", "أقرب مطعم إلي", "مطعم قريب مني", "احسب 15 + 20", "شو الأكل اللي بحبه", "بدي أنام"]) {
      const s = detectStudy(t);
      assert.ok(!s.entity, t);
    }
    assert.ok(!plan("مطعم قريب مني").tools.includes("browser_search"));
  });
});

describe("«كم بتشوف؟» is a request for an estimate", () => {
  test("the colloquial ways of asking are recognised and bring the estimate rules (range, assumptions, confidence, wealth ≠ revenue)", () => {
    for (const t of ["يعني انت كم بتشوف", "كم بتشوف ثروتهم", "شو تقديرك", "خمّنلي كم راتبه", "your estimate?"]) {
      const s = detectStudy(t);
      assert.ok(s.estimate, t);
      const text = modeInstructions(s).join("\n");
      assert.match(text, /ESTIMATE WANTED/, t);
      assert.match(text, /net worth/, t);
    }
    assert.ok(!detectStudy("كم الساعة هلق").estimate);
  });
});

describe("the base prompt carries the conversation rules", () => {
  test("no repeated greeting, one dialect, one clarifying question, confidence that matches the source", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("./prompt.ts", import.meta.url), "utf8");
    for (const must of [/Never open with a greeting/, /never slide into formal Arabic/, /at most ONE clarifying question/, /never the same/, /a guess is never stated like a fact/, /details of real businesses or people/]) assert.match(src, must);
  });
});
