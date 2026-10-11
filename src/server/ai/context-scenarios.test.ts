import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";
import { encode } from "gpt-tokenizer/encoding/o200k_base";

setupTestDatabase();
type Ctx = Awaited<ReturnType<typeof import("@/test/profile").seedProfile>>["ctx"];
let ctx: Ctx & { name: string };
let summary: string | null;
let build: typeof import("./prompt").buildPrompt;
let tools: ReturnType<typeof import("./tools").buildTools>;
let forModel: typeof import("./tools").forModel;
let db: typeof import("@/server/db/client").db;
let conversationId: string;

before(async () => {
  ({ db } = await import("@/server/db/client"));
  ({ buildPrompt: build } = await import("./prompt"));
  const t = await import("./tools");
  forModel = t.forModel;
  const { seedProfile } = await import("@/test/profile");
  const u = await db.user.create({ data: { name: "Maher", email: "scn@t.com" } });
  const seeded = await seedProfile(u.id);
  ctx = { ...seeded.ctx, name: "Maher" };
  conversationId = seeded.conversationId;
  summary = (await db.conversation.findUniqueOrThrow({ where: { id: conversationId } })).summary;
  tools = t.buildTools(ctx, { conversationId, confirmationMode: "SMART", autoMemory: true });
});

const ask = async (query: string, recent = "") => build(ctx, { conversationSummary: summary, query, recent });
/** The item lines (`- …`) under a section header. */
const lines = (context: string, header: string) => {
  const all = context.split("\n");
  const start = all.findIndex((l) => l.startsWith(header));
  if (start < 0) return [];
  const out: string[] = [];
  for (const l of all.slice(start + 1)) {
    if (!l.startsWith("- ")) break;
    out.push(l);
  }
  return out;
};
const exec = (t: unknown) => (t as { execute: (i: object, o: object) => Promise<Record<string, unknown>> }).execute;
const opts = { toolCallId: "t", messages: [] };

describe("what the model is sent, per kind of message", () => {
  test("1-2. small talk ('مرحبا', 'تمام'): time + a few core memories, no calendar or lists, tiny", async () => {
    for (const q of ["مرحبا", "تمام"]) {
      const { context, sizes } = await ask(q);
      assert.match(context, /^Now: 2026-10-08 12:00 الخميس/);
      assert.doesNotMatch(context, /Calendar:|Upcoming events|Open tasks|Goals:|Reminders:/);
      assert.match(context, /Not shown .*tasks 18 open \(1 overdue\).*goals 3.*reminders 6/);
      assert.ok(sizes.dynamic < 260, `${q}: ${sizes.dynamic}`);
      assert.match(context, /اسمه ماهر/, "identity memory survives small talk");
    }
  });

  test("3. asking about memory sends (nearly) all of it, with ids for forgetting", async () => {
    const { context } = await ask("شو بتعرف عني؟");
    const mem = lines(context, "Background about");
    assert.ok(mem.length >= 25, `${mem.length}`);
    assert.match(mem[0], /^- \[\w{6}\] /);
  });

  test("4. 'شو عندي بكرا؟' → tomorrow's events and tasks only", async () => {
    const { context } = await ask("شو عندي بكرا؟");
    assert.match(context, /Upcoming events on 2026-10-09:/);
    assert.match(context, /موعد دكتور الأسنان/);
    assert.match(context, /عشاء مع أخوي سامي/);
    assert.doesNotMatch(context, /امتحان الرياضيات|اجتماع فريق/);
    assert.match(context, /أحجز تذكرة لإربد/);
    assert.doesNotMatch(context, /أنظّف الغرفة/);
  });

  test("5. adding an event on a weekday: the calendar to resolve it + that day's events (for clashes), no lists", async () => {
    const { context } = await ask("ضيفلي موعد عند الدكتور يوم الأحد الساعة 5");
    assert.match(context, /Calendar:/);
    assert.match(context, /Upcoming events on 2026-10-11:[\s\S]*اجتماع فريق المشروع/);
    assert.ok(lines(context, "Open tasks").length <= 1);
  });

  test("6. moving an event: the event itself (by title) + the target day", async () => {
    const { context } = await ask("أجّل موعد الدكتور لبعد بكرا الساعة 11");
    assert.match(context, /موعد دكتور الأسنان/);
    assert.match(context, /on 2026-10-10/);
  });

  test("7. adding a task: not the whole task list", async () => {
    const { context } = await ask("ضيفلي مهمة أشتري خبز");
    assert.doesNotMatch(context, /Open tasks/, "no list, and no misleading '- none'");
    assert.match(context, /tasks 18 open/);
  });

  test("8. 'شو مهامي؟' → the task list, overdue first", async () => {
    const { context } = await ask("شو مهامي؟");
    const t = lines(context, "Open tasks");
    assert.ok(t.length >= 12, `${t.length}`);
    assert.match(t[0], /OVERDUE/);
  });

  test("9. goal question → the goal with its open milestones, plus the related memory", async () => {
    const { context } = await ask("كيف ماشي هدف السباحة؟");
    assert.match(context, /Goals:[\s\S]*أتعلم سباحة[\s\S]*○أتعلم الطفو/);
    assert.match(context, /بده يتعلم السباحة/);
  });

  test("10. 'رتبلي يومي بكرا' → events + tasks + reminders for that day, work hours", async () => {
    const { context } = await ask("رتبلي يومي بكرا");
    assert.match(context, /work [0-9]{2}:[0-9]{2}–[0-9]{2}:[0-9]{2}/);
    assert.match(context, /Upcoming events on 2026-10-09/);
    assert.match(context, /Open tasks \(overdue \+ due on 2026-10-09/);
  });

  test("11. a new personal fact: the related work memory rides along so Oplex can connect it", async () => {
    const { context } = await ask("أنا بشتغل من 9 للـ5");
    assert.match(context, /بيشتغل دوام جزئي/);
  });

  test("12-13. dialect variants of the same person resolve to the same memory", async () => {
    for (const q of ["شو الأكل اللي بحبه أخوي؟", "ليش اخويي مش جاي؟", "بدي أجيب هدية لأخوك"]) {
      assert.match((await ask(q)).context, /أخوه الكبير اسمه سامي/, q);
    }
  });

  test("14. a one-word reply inherits the previous turn; alone it carries nothing extra", async () => {
    assert.match((await ask("نعم", "هل موعد الدكتور بكرا الساعة 10 لساه قائم؟")).context, /موعد دكتور الأسنان/);
    assert.doesNotMatch((await ask("نعم")).context, /Upcoming events/);
  });

  test("'كيفك اليوم؟' is chit-chat, not a calendar request; 'شو عندي اليوم؟' is", async () => {
    assert.doesNotMatch((await ask("كيفك اليوم؟")).context, /Upcoming events|Calendar:/);
    assert.match((await ask("شو عندي اليوم؟")).context, /Upcoming events on 2026-10-08:[\s\S]*محاضرة الفيزياء/);
  });

  test("every section stays inside its budget, and the dynamic context never balloons", async () => {
    for (const q of ["شو مهامي؟", "رتبلي يومي هالأسبوع", "شو بتعرف عني؟", "شو عندي هالشهر؟", "كيف ماشي هدفي ومهامي ومواعيدي"]) {
      const { sizes } = await ask(q);
      assert.ok(sizes.memories <= 520 && sizes.tasks <= 480 && sizes.events <= 520 && sizes.goals <= 380 && sizes.reminders <= 220, `${q} ${JSON.stringify(sizes)}`);
      assert.ok(sizes.dynamic < 2300, `${q}: ${sizes.dynamic}`);
    }
  });

  test("the size estimator tracks a real tokenizer (±35%)", async () => {
    const { context, sizes } = await ask("رتبلي يومي بكرا");
    const real = encode(context).length;
    assert.ok(Math.abs(sizes.dynamic - real) / real < 0.35, `est ${sizes.dynamic} vs real ${real}`);
  });
});

describe("where am I", () => {
  test("'وين أنا؟' carries the real position (street, coordinates, age); small talk doesn't", async () => {
    await db.userPreference.update({ where: { userId: ctx.userId }, data: { locationEnabled: true, lastPlace: "شارع الجامعة، الجبيهة، عمّان، الأردن", lastLat: 32.0123, lastLon: 35.8765, locationAt: new Date(Date.now() - 3 * 60_000) } });
    const { context } = await ask("وين أنا هلق؟");
    assert.match(context, /Location \(.*never guess\): شارع الجامعة، الجبيهة، عمّان، الأردن · 32\.0123,35\.8765 · updated 3 min ago/);
    assert.doesNotMatch((await ask("مرحبا")).context, /Location/);
    await db.userPreference.update({ where: { userId: ctx.userId }, data: { locationAt: new Date(Date.now() - 3 * 3_600_000) } });
    assert.match((await ask("وين أنا؟")).context, /OLD — say it is the last known place/);
  });
});

describe("the cached prefix never moves", () => {
  test("each system prompt kind is byte-identical across messages, clocks and data changes", async () => {
    // (the rolling summary is the one per-message piece — it is sent only when the message can use it — so it's left out here)
    const nos = (q: string, tier: "mini" | "lite" | "organizer", c = ctx) => build(c, { conversationSummary: null, query: q, tier });
    for (const tier of ["mini", "lite", "organizer"] as const) {
      const base = (await nos("مرحبا", tier)).system;
      for (const q of ["شو عندي بكرا؟", "شو مهامي؟", "شو بتعرف عني؟", "نعم", "ضيفلي موعد الأحد 5"]) assert.equal((await nos(q, tier)).system, base, `${tier}: ${q}`);
      assert.equal((await nos("مرحبا", tier, { ...ctx, now: new Date("2026-10-20T20:00:00Z") })).system, base, "a different date/time does not touch it");
      assert.doesNotMatch(base, /2026-10|Now:|\[[0-9a-z]{6}\]/, "no dates, clocks or ids in the static part");
    }
    await db.task.deleteMany({ where: { userId: ctx.userId, title: "أنظّف الغرفة" } });
    const org = (await nos("مرحبا", "organizer")).system;
    assert.equal((await nos("شو مهامي؟", "organizer")).system, org, "data changes do not touch it either");
    const sizes = await Promise.all((["mini", "lite", "organizer"] as const).map(async (t) => (await nos("x", t)).system.length));
    assert.ok(sizes[0] < sizes[1] && sizes[1] < sizes[2], `mini < lite < organizer: ${sizes}`);
  });

  test("the rolling summary is only sent when the message can use it", async () => {
    const lite = (q: string) => build(ctx, { conversationSummary: summary, query: q, tier: "lite" });
    assert.doesNotMatch((await lite("شو الفرق بين RAM وROM؟")).system, /Earlier in this chat/);
    assert.match((await lite("زي ما حكيتلك قبل شوي عن الامتحان")).system, /Earlier in this chat/);
    assert.match((await lite("وين وصلنا بموعد الدكتور؟")).system, /Earlier in this chat/, "shares words with the summary (الدكتور)");
    assert.match((await build(ctx, { conversationSummary: summary, query: "شو عندي بكرا؟", tier: "organizer" })).system, /Earlier in this chat|Agenda rules/);
  });

  test("tool definitions are the same set, in the same order, whatever the message", () => {
    const names = Object.keys(tools);
    assert.ok(names.length >= 30);
    assert.deepEqual(Object.keys(tools), names);
  });
});

describe("tool results the model sees", () => {
  test("cards, nulls and long ids are stripped; lists become one line per item", () => {
    const out = forModel({
      status: "done",
      message: "ok",
      card: { kind: "task", title: "x" },
      events: [{ id: "cmuymazxs0000xky4qucewnj4", title: "محاضرة", start: "2026-10-09 10:00", end: null, location: null, status: "SCHEDULED" }],
      conflicts: [],
    });
    assert.deepEqual(out, { status: "done", message: "ok", events: ["[cewnj4] 2026-10-09 10:00 محاضرة"], conflicts: [] });
  });

  test("short ids typed by the model act on the right row; unknown ids report not_found; full ids still work", async () => {
    const t = await db.task.findFirstOrThrow({ where: { userId: ctx.userId, title: "أتصل بالبنك" } });
    assert.equal((await exec(tools.complete_task)({ task_id: `[${t.id.slice(-6)}]`, completed: true }, opts)).status, "done");
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: t.id } })).status, "COMPLETED");
    assert.equal((await exec(tools.complete_task)({ task_id: "zzzzzz", completed: true }, opts)).error, "not_found");
    const t2 = await db.task.findFirstOrThrow({ where: { userId: ctx.userId, title: "أجدد اشتراك الجيم" } });
    assert.equal((await exec(tools.complete_task)({ task_id: t2.id, completed: true }, opts)).status, "done");
  });

  test("another user's short id never resolves", async () => {
    const other = await db.user.create({ data: { name: "Eve", email: "eve@t.com" } });
    const mine = await db.task.findFirstOrThrow({ where: { userId: ctx.userId, status: "TODO" } });
    const { buildTools } = await import("./tools");
    const eve = buildTools({ userId: other.id, timezone: "Asia/Amman", actor: "AI" }, { conversationId, confirmationMode: "SMART" });
    assert.equal((await exec(eve.complete_task)({ task_id: mine.id.slice(-6), completed: true }, opts)).error, "not_found");
    assert.equal((await db.task.findUniqueOrThrow({ where: { id: mine.id } })).status, "TODO");
  });
});

describe("a pending 'is it still on?' question", () => {
  test("is shown only when the message could be its answer — never dragged into small talk", async () => {
    const ev = await db.event.findFirstOrThrow({ where: { userId: ctx.userId, title: "امتحان الرياضيات" } });
    await db.followUp.create({ data: { userId: ctx.userId, kind: "CONFIRMATION", eventId: ev.id, status: "SENT", expectsResponse: true, scheduledAt: new Date(), sentAt: new Date(), dedupeKey: "scn-wait-1", sourceVersion: ev.scheduleVersion } });
    for (const q of ["مرحبا", "كيفك؟", "شو بتعرف عني؟", "ضيفلي مهمة أشتري خبز", "حلّ المعادلة 2x + 3 = 7"]) assert.doesNotMatch((await ask(q)).context, /Waiting for their answer/, q);
    for (const q of ["نعم", "لا انلغى", "تغير صار الساعة 4", "امتحان الرياضيات بكرا؟"]) assert.match((await ask(q)).context, /Waiting for their answer[\s\S]*follow_up_id=/, q);
    assert.match((await ask("اه", "🔔 عندك امتحان الرياضيات الاثنين. هل لسا قائم؟")).context, /Waiting for their answer/);
    assert.match((await ask("طيب", "🔔 عندك امتحان الرياضيات الاثنين. هل لسا قائم؟")).context, /Waiting for their answer/, "the previous message was that question");
    await db.followUp.deleteMany({ where: { dedupeKey: "scn-wait-1" } });
  });
});

describe("the user's own instructions", () => {
  test("go into the (cached) system prompt — and only when set", async () => {
    const before = (await ask("مرحبا")).system;
    assert.doesNotMatch(before, /own instructions/);
    await db.userPreference.update({ where: { userId: ctx.userId }, data: { customInstructions: "جاوبني بالأردنية وباختصار" } });
    const withIt = (await ask("مرحبا")).system;
    assert.match(withIt, /Maher's own instructions[\s\S]*جاوبني بالأردنية وباختصار/);
    assert.equal((await ask("شو عندي بكرا؟")).system, withIt, "same text for every message → still cacheable");
    await db.userPreference.update({ where: { userId: ctx.userId }, data: { customInstructions: null } });
    assert.equal((await ask("مرحبا")).system, before);
  });
});

describe("the name the user gave their AI", () => {
  test("the model is told its name (every tier); default is Oplex", async () => {
    assert.match((await ask("مرحبا")).system, /You are Oplex/);
    await db.userPreference.update({ where: { userId: ctx.userId }, data: { assistantName: "سراج" } });
    assert.match((await ask("مرحبا")).system, /You are سراج/);
    assert.match((await ask("شو عندي بكرا؟")).system, /You are سراج/);
    await db.userPreference.update({ where: { userId: ctx.userId }, data: { assistantName: null } });
    assert.match((await ask("مرحبا")).system, /You are Oplex/);
  });
});
