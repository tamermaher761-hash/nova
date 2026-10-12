import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { detectStudy, modeInstructions } from "./context-select";
import { planTurn } from "./tool-router";

const plan = (text: string) =>
  planTurn(text, "", {
    now: DateTime.fromISO("2026-10-08T12:00", { zone: "Asia/Amman" }),
    available: ["get_agenda", "search_events", "create_event", "update_event", "ask_user", "create_task"],
    awaitingFollowUp: false,
    autoMemory: true,
    locationHistory: true,
    previousUsedTools: false,
    hasPhotos: false,
    study: detectStudy(text),
  });

describe("exam requests", () => {
  test("«اعملي امتحان دوائر» is an exam, not a calendar event", () => {
    for (const t of ["اعملي امتحان دوائر", "بدي امتحان دوائر كهربائية مستوى جامعي", "سويلي اختبار عن قانون كيرشوف", "اختبرني بالدوائر", "make me a circuits exam", "جهزلي كويز فيزياء"]) {
      assert.equal(detectStudy(t).exam, true, t);
      const p = plan(t);
      assert.equal(p.tier, "lite", t);
      assert.deepEqual(p.tools, [], t);
    }
    assert.ok(modeInstructions(detectStudy("اعملي امتحان دوائر")).some((m) => m.startsWith("EXAM MODE")));
  });
  test("an exam on the CALENDAR stays a calendar matter", () => {
    for (const t of ["عندي امتحان دوائر الاثنين", "متى امتحان الدوائر؟", "ضيف امتحان الدوائر بكرا الساعة 10", "بدي أحضّر لامتحان الدوائر"]) assert.ok(!detectStudy(t).exam, t);
    assert.equal(plan("ضيف امتحان الدوائر بكرا الساعة 10").tier, "organizer");
  });
});

describe("hard moments", () => {
  test("a breakup or failure brings the supportive-but-firm voice (with the verses), calm chat does not", () => {
    for (const t of ["صاحبتي تركتني", "رسبت بالامتحان وحاسس حالي فاشل", "أنا مضغوط كثير وتعبان"]) {
      assert.equal(detectStudy(t).feelings, true, t);
      const m = modeInstructions(detectStudy(t)).join("\n");
      assert.match(m, /HARD MOMENT/);
      assert.match(m, /إِنَّ مَعَ الْعُسْرِ يُسْرًا/);
      assert.match(m, /self-harm/);
    }
    assert.doesNotMatch(modeInstructions(detectStudy("شو الفرق بين RAM وROM؟")).join("\n"), /HARD MOMENT/); // a plain question only gets the answer-craft rules
    assert.equal(modeInstructions(detectStudy("مرحبا")).length, 0);
  });
});
