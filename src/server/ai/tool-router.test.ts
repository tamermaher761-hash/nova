import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { planTurn, type Plan } from "./tool-router";

const ALL = [
  "get_agenda", "search_events", "create_event", "update_event", "delete_event", "list_tasks", "search_tasks", "create_task", "update_task", "complete_task", "delete_task",
  "list_reminders", "create_reminder", "cancel_reminder", "ask_user", "find_free_time", "what_should_i_do_now", "list_goals", "create_goal", "complete_milestone", "set_goal_status",
  "link_task_to_goal", "delete_goal", "remember", "forget_memory", "get_weather", "find_nearby", "save_place", "where_was_i", "delete_place", "search_history", "resolve_follow_up", "browser_search", "get_activity", "route_to",
  "add_expense", "list_expenses", "expense_summary", "delete_expense",
];
const now = DateTime.fromISO("2026-10-08T12:00", { zone: "Asia/Amman" });
const plan = (text: string, o: Partial<{ recent: string; awaitingFollowUp: boolean; autoMemory: boolean; locationHistory: boolean; previousUsedTools: boolean }> = {}): Plan =>
  planTurn(text, o.recent ?? "", {
    now,
    available: ALL,
    awaitingFollowUp: o.awaitingFollowUp ?? false,
    autoMemory: o.autoMemory ?? true,
    locationHistory: o.locationHistory ?? true,
    previousUsedTools: o.previousUsedTools ?? false,
    hasPhotos: false,
    study: { math: false, lesson: false },
  });

describe("turn planner (the token diet)", () => {
  test("greetings and acks: the MINI prompt (~90 tokens) and no tools", () => {
    for (const t of ["مرحبا", "تمام", "شكراً", "هلا", "كيفك؟", "صباح الخير", "يسلمو", "كيفك يا معلم", "هلا يا صاحبي"]) {
      const p = plan(t);
      assert.equal(p.tier, "mini", t);
      assert.deepEqual(p.tools, [], t);
    }
    assert.equal(plan("تمام", { previousUsedTools: true }).tier, "organizer", "an ack after a tool turn is not small talk");
  });

  test("chat, general knowledge, math and lessons: the lite prompt and NO tools", () => {
    for (const t of ["كيفك؟ مضغوط شوي من الدراسة", "شو الفرق بين الذكاء الاصطناعي والتعلم الآلي؟", "حل المعادلة 2x + 3 = 11", "اشرحلي درس التمثيل الضوئي", "ترجملي هالجملة للإنجليزي", "اكتبلي رسالة شكر لأستاذي"]) {
      const p = plan(t);
      assert.equal(p.tier, "lite", t);
      assert.deepEqual(p.tools, [], t);
    }
  });

  test("agenda messages get the organizer rules and just the tools they need", () => {
    const view = plan("شو عندي بكرا؟");
    assert.equal(view.tier, "organizer");
    assert.ok(view.tools.includes("get_agenda") && !view.tools.includes("create_goal") && !view.tools.includes("get_weather"));

    const add = plan("يوم الأحد عندي موعد الساعة 2 العصر عند الدكتور");
    assert.equal(add.tier, "organizer");
    assert.ok(add.tools.includes("create_event") && add.tools.includes("ask_user") && add.tools.includes("update_event"));
    assert.ok(!add.tools.includes("create_goal") && !add.tools.includes("delete_task"));

    const task = plan("ضيفلي مهمة أشتري خبز");
    assert.ok(task.tools.includes("create_task") && !task.tools.includes("create_event"));

    const rem = plan("ذكّرني بكرا الساعة 9 أدرس");
    assert.ok(rem.tools.includes("create_reminder"));

    const edit = plan("أجّل موعد الدكتور لبعد بكرا");
    assert.ok(["search_events", "update_event", "delete_event"].every((t) => edit.tools.includes(t)));

    const del = plan("احذف مهمة الخبز");
    assert.ok(del.tools.includes("delete_task") && del.tools.includes("search_tasks"));

    const goal = plan("بدي أتعلم سباحة بشهرين");
    assert.ok(goal.tools.includes("create_goal"));

    const free = plan("شو أعمل هلق؟ رتبلي يومي");
    assert.ok(free.tools.includes("what_should_i_do_now") && free.tools.includes("find_free_time"));
  });

  test("a message with a time but no keyword is still an event; several things in one message → all their tools", () => {
    assert.ok(plan("الأحد الساعة 5 مع صاحبي").tools.includes("create_event"));
    const multi = plan("ضيفلي موعد دكتور بكرا الساعة 10 ومهمة أشتري هدية وذكّرني الساعة 8");
    for (const t of ["create_event", "create_task", "create_reminder", "ask_user"]) assert.ok(multi.tools.includes(t), t);
  });

  test("specialised tools join on their own cues, in either tier", () => {
    assert.deepEqual(plan("كيف الطقس بكرا؟").tools, ["get_weather"]);
    assert.equal(plan("كيف الطقس بكرا؟").tier, "lite");
    assert.deepEqual(plan("وين أقرب صيدلية؟").tools, ["find_nearby"]);
    assert.ok(plan("وين رحت اليوم؟").tools.includes("where_was_i"));
    assert.ok(plan("وين رحت اليوم؟", { locationHistory: false }).tools.every((t) => t !== "where_was_i"));
    assert.ok(plan("شو قلتلك عن الكورس زمان؟").tools.includes("search_history"));
    assert.ok(plan("شو سعر الدولار اليوم؟").tools.includes("browser_search"));
    assert.ok(plan("انسى إنو بحب القهوة").tools.includes("forget_memory"));
  });

  test("movement and route questions bring their own tools only", () => {
    for (const t of ["كم خطوة مشيت اليوم؟", "كم مشيت اليوم", "أنا ماشي ولا بالسيارة؟", "كم قعدت بالسيارة اليوم؟"]) {
      const p = plan(t);
      assert.ok(p.tools.includes("get_activity"), t);
      assert.equal(p.tier, "lite", t);
      assert.deepEqual(p.tools, ["get_activity"], t);
    }
    for (const t of ["كم باقي للجامعة؟", "قديش بوصل عالبيت؟", "كم يبعد المول؟"]) assert.ok(plan(t).tools.includes("route_to"), t);
    assert.ok(plan("كم قعدت بالجامعة هالأسبوع؟").tools.includes("where_was_i"));
    assert.ok(!plan("شو عندي بكرا؟").tools.includes("get_activity"));
  });

  test("replies that belong to the previous turn keep that turn's tools", () => {
    assert.equal(plan("نعم").tier, "lite", "a lone «نعم» with nothing pending is just chat");
    const answer = plan("نعم", { awaitingFollowUp: true });
    assert.equal(answer.tier, "organizer");
    assert.ok(answer.tools.includes("resolve_follow_up") && answer.tools.includes("update_event"));
    assert.ok(plan("تغير صار الساعة 4", { awaitingFollowUp: true }).tools.includes("resolve_follow_up"));
    const carried = plan("الساعة 4", { previousUsedTools: true });
    assert.equal(carried.tier, "organizer");
    assert.ok(carried.tools.includes("create_event"));
    assert.ok(plan("شو عندي بكرا؟", { previousUsedTools: true }).tools.length <= 5, "a fresh question after a tool turn is just a view");
  });

  test("consent-mode memory: personal statements can reach `remember`; with auto-memory on they don't need it", () => {
    assert.ok(plan("بحب القهوة بدون سكر", { autoMemory: false }).tools.includes("remember"));
    assert.ok(!plan("بحب القهوة بدون سكر").tools.includes("remember"));
    assert.ok(plan("تذكّر إني بدرس بالليل").tools.includes("remember"));
  });

  test("a typical organizer message costs a fraction of the full tool set", () => {
    assert.ok(plan("ضيفلي مهمة أشتري خبز").tools.length <= 6);
    assert.ok(plan("شو عندي بكرا؟").tools.length <= 6);
  });
});

describe("money talk gets the spending tools, not the organizer", () => {
  test("«صرفت 5 دنانير قهوة» / «كم صرفت هالشهر؟» / «قبضت راتبي»", () => {
    for (const t of ["صرفت 5 دنانير على القهوة", "كم صرفت هالشهر؟", "قبضت راتبي 600", "دفعت فاتورة الكهربا 23", "how much did I spend this month"]) {
      const p = plan(t);
      assert.ok(p.tools.includes("add_expense") && p.tools.includes("expense_summary"), t);
      assert.notEqual(p.tier, "organizer", t);
    }
  });
  test("ordinary chat does not carry them", () => {
    assert.ok(plan("مرحبا كيفك").tools.every((x) => !x.includes("expense")));
    assert.ok(plan("اشرحلي قانون نيوتن الثاني").tools.every((x) => !x.includes("expense")));
  });
});

test("a pasted schedule gets the bulk tool", async () => {
  const { planTurn } = await import("./tool-router");
  const { DateTime } = await import("luxon");
  const table = "ضيفهم\n| 14/10/2026 | 08:15 | 09:00 | اجتماع |\n| 14/10/2026 | 10:30 | 12:00 | مراجعة |\n| 15/10/2026 | 07:45 | 08:30 | موعد طبي |";
  const p = planTurn(table, "", { now: DateTime.fromISO("2026-10-13T10:00"), available: ["create_events", "create_event", "search_events", "get_agenda", "ask_user"], awaitingFollowUp: false, autoMemory: true, locationHistory: false, previousUsedTools: false, hasPhotos: false, study: {} as never });
  assert.equal(p.tier, "organizer");
  assert.ok(p.tools.includes("create_events"));
});
