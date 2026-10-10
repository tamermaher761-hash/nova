import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { detectStudy, imageKinds, modeInstructions } from "./context-select";
import { planTurn } from "./tool-router";

const ALL = ["get_agenda", "search_events", "create_event", "update_event", "ask_user", "create_task", "calculate", "browser_search", "get_weather"];
const plan = (text: string) =>
  planTurn(text, "", {
    now: DateTime.fromISO("2026-10-08T12:00", { zone: "Asia/Amman" }),
    available: ALL,
    awaitingFollowUp: false,
    autoMemory: true,
    locationHistory: true,
    previousUsedTools: false,
    hasPhotos: false,
    study: detectStudy(text),
  });
const modes = (t: string) => modeInstructions(detectStudy(t)).join("\n");

describe("deep thinking", () => {
  test("decisions, comparisons, code and design get the deep-thinking instructions", () => {
    for (const t of [
      "قارنلي بين React و Vue لمشروع صغير",
      "شو الأفضل لي: أكمل ماجستير ولا أشتغل؟ عندي عرضين",
      "اكتبلي كود python يقرأ ملف CSV ويحسب المتوسط",
      "بدي نصيحتك: أترك الوظيفة وأبدأ مشروعي؟",
      "ليش التطبيق بيبطّأ لما تزيد البيانات عندي بالجدول؟",
    ]) {
      assert.equal(detectStudy(t).deep, true, t);
      assert.match(modes(t), /DEEP THINKING/, t);
      assert.equal(plan(t).tier, "lite", t);
    }
  });
  test("chat, calendar and short questions stay light", () => {
    for (const t of ["مرحبا كيفك", "ضيفلي موعد دكتور بكرا الساعة 10", "ليش زعلان؟", "شو الطقس بكرا", "حل المعادلة 2x + 3 = 11"]) assert.ok(!detectStudy(t).deep, t);
    assert.ok(detectStudy("كتبتلك رسالة طويلة ".repeat(15)).deep, "a very long message is a real question");
  });
});

describe("the calculator joins when numbers need exactness", () => {
  test("math, percentages and conversions", () => {
    for (const t of ["حل المعادلة 2x + 3 = 11", "احسبلي 17.5% من 2480", "كم يساوي 12345 * 6789", "حوّل 5 كم لأمتار", "كم قسط السيارة إذا الفايدة 6%"]) assert.ok(plan(t).tools.includes("calculate"), t);
  });
  test("not for calendar talk or dates", () => {
    for (const t of ["ضيفلي موعد 12/10 الساعة 10", "شو عندي بكرا؟", "مرحبا"]) assert.ok(!plan(t).tools.includes("calculate"), t);
  });
});

describe("live facts", () => {
  test("prices and news: answer only from the search", () => {
    assert.match(modes("شو سعر الدولار اليوم؟"), /LIVE FACTS/);
    assert.ok(plan("شو سعر الدولار اليوم؟").tools.includes("browser_search"));
    assert.doesNotMatch(modes("مرحبا"), /LIVE FACTS/);
  });
});

describe("reading photos", () => {
  const rx = "TYPE: receipt · LANG: en · QUALITY: good\nMilk 2 x 1.50 = 3.00\nSubtotal 13.45  Tax 16% 2.15  TOTAL 15.60 - paid 12/10";
  const ex = "TYPE: exercise · LANG: en · QUALITY: good\n1) Solve $2x+3=11$\n2) x^2 - 5x + 6 = 0";
  const nt = "TYPE: notes · LANG: ar · QUALITY: ok\n" + "الخلية هي وحدة البناء الأساسية للكائن الحي. ".repeat(20);

  test("the reader's TYPE tag decides the rules: a receipt is not an equation", () => {
    assert.equal(imageKinds([rx]).mathy, false);
    assert.equal(imageKinds([ex]).mathy, true);
    const n = imageKinds([nt]);
    assert.equal(n.mathy, false);
    assert.equal(n.texty, true, "long notes get the teacher rules");
    assert.deepEqual(imageKinds([rx, ex]).types, ["receipt", "exercise"]);
  });
  test("untagged readings still work (older messages)", () => {
    assert.equal(imageKinds(["Handwritten page. 1) Solve $2x+3=7$"]).mathy, true);
    assert.equal(imageKinds(["a grey cat on a sofa"]).mathy, false);
  });
  test("the answer rules name every kind of photo, and a receipt gets no math mode", () => {
    const rules = modeInstructions(detectStudy("شو المجموع؟"), imageKinds([rx])).join("\n");
    assert.match(rules, /receipt \/ table \/ chart/);
    assert.match(rules, /screenshot-code/);
    assert.match(rules, /confirm it/);
    assert.doesNotMatch(rules, /MATH MODE/);
    assert.match(modeInstructions(detectStudy("حل لي هالتمارين"), imageKinds([ex])).join("\n"), /MATH MODE/);
  });
  test("a photo brings the calculator", () => {
    const p = planTurn("شو المجموع؟", "", { now: DateTime.fromISO("2026-10-08T12:00", { zone: "Asia/Amman" }), available: ALL, awaitingFollowUp: false, autoMemory: true, locationHistory: true, previousUsedTools: false, hasPhotos: true, study: detectStudy("شو المجموع؟") });
    assert.ok(p.tools.includes("calculate"));
  });
});
