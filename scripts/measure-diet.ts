/**
 * Per-request input tokens, BEFORE (everything, every time) vs AFTER (the token diet), real tokenizer, realistic profile:
 *   npx tsx --conditions=react-server scripts/measure-diet.ts
 */
import { setupTestDatabase } from "../src/test/db";
setupTestDatabase();
import { encode } from "gpt-tokenizer/encoding/o200k_base";
const tok = (s: string) => encode(s).length;

(async () => {
  const { seedProfile } = await import("../src/test/profile");
  const { db } = await import("../src/server/db/client");
  const { buildPrompt, withContext } = await import("../src/server/ai/prompt");
  const { buildTools } = await import("../src/server/ai/tools");
  const { planTurn } = await import("../src/server/ai/tool-router");
  const { toModelHistory } = await import("../src/server/ai/history");
  const { detectStudy, modeInstructions } = await import("../src/server/ai/context-select");
  const { recentExchange } = await import("../src/server/ai/agent");
  const { z } = await import("zod");
  const { DateTime } = await import("luxon");
  type UIMessage = import("ai").UIMessage;

  const u = await db.user.create({ data: { name: "Maher", email: "diet@nova.test" } });
  const { ctx, conversationId } = await seedProfile(u.id);
  const c = { ...ctx, name: "Maher" };
  const summary = (await db.conversation.findUniqueOrThrow({ where: { id: conversationId } })).summary;
  const tools = buildTools(c, { conversationId, confirmationMode: "SMART", autoMemory: true });
  const names = Object.keys(tools);
  const defTokens = new Map(names.map((n) => [n, tok(JSON.stringify({ name: n, description: (tools[n as keyof typeof tools] as { description?: string }).description, parameters: z.toJSONSchema((tools[n as keyof typeof tools] as unknown as { inputSchema: import("zod").ZodType }).inputSchema) }))]));
  const sumTools = (list: string[]) => list.reduce((n, t) => n + (defTokens.get(t) ?? 0), 0);

  // A realistic earlier conversation (3 exchanges, one with a long math answer and one with a tool call).
  const long = "نحدد المعاملات ثم نحسب المميّز ثم نطبق القانون العام خطوة بخطوة مع التحقق من الجواب. ".repeat(9);
  const T = (role: "user" | "assistant", text: string): UIMessage => ({ id: Math.random().toString(), role, parts: [{ type: "text", text }] });
  const history: UIMessage[] = [
    T("user", "حلّلي المعادلة x² − 5x + 6 = 0"), T("assistant", long),
    T("user", "ضيفلي مهمة أشتري هدية لأمي"),
    { id: "t1", role: "assistant", parts: [{ type: "tool-create_task", toolCallId: "1", state: "output-available", input: { title: "أشتري هدية لأمي" }, output: { status: "done", message: "أضفت مهمة: أشتري هدية لأمي", card: { kind: "task", title: "x" } } } as never, { type: "text", text: "تمام، ضفتها." }] },
    T("user", "شكراً"), T("assistant", "العفو ماهر!"),
  ];
  const fullHistoryTokens = (h: UIMessage[]) => h.reduce((n, m) => n + tok(JSON.stringify(m.parts)), 0);

  const SCENARIOS = ["مرحبا", "تمام", "شو الفرق بين RAM وROM؟", "حل المعادلة 2x + 3 = 11", "اشرحلي درس التمثيل الضوئي", "شو عندي بكرا؟", "يوم الأحد عندي موعد الساعة 2 عند الدكتور", "ضيفلي مهمة أشتري خبز", "أجّل موعد الدكتور لبعد بكرا", "بدي أتعلم سباحة بشهرين", "وين أقرب صيدلية؟", "كيف الطقس بكرا؟"];
  const now = DateTime.fromJSDate(ctx.now, { zone: "Asia/Amman" });
  let before = 0;
  let after = 0;
  console.log("message".padEnd(46), "BEFORE", "AFTER", "  cut   (system · tools · history · context)");
  for (const msg of SCENARIOS) {
    const study = detectStudy(msg);
    const modes = modeInstructions(study);
    const old = await buildPrompt(c, { conversationSummary: summary, query: msg, recent: recentExchange(history), modes });
    const bTot = tok(old.system) + sumTools(names) + fullHistoryTokens(history) + tok(withContext(old.context, msg));
    const plan = planTurn(msg, recentExchange(history), { now, available: names, awaitingFollowUp: false, autoMemory: true, locationHistory: true, previousUsedTools: false, hasPhotos: false, study });
    const neu = await buildPrompt(c, { conversationSummary: summary, query: msg, recent: recentExchange(history), modes, tier: plan.tier });
    const past = toModelHistory(history, plan.tier === "mini" ? 2 : plan.tier === "lite" ? 4 : 8);
    const parts = [tok(neu.system), sumTools(plan.tools), fullHistoryTokens(past), tok(withContext(neu.context, msg))];
    const aTot = parts.reduce((a, b) => a + b, 0);
    before += bTot;
    after += aTot;
    console.log(msg.padEnd(46), String(bTot).padStart(6), String(aTot).padStart(5), `${String(Math.round((1 - aTot / bTot) * 100)).padStart(4)}%  (${parts.join(" · ")})  ${plan.tier}/${plan.tools.length} tools`);
  }
  console.log("AVERAGE".padEnd(46), String(Math.round(before / SCENARIOS.length)).padStart(6), String(Math.round(after / SCENARIOS.length)).padStart(5), `${String(Math.round((1 - after / before) * 100)).padStart(4)}%`);
  process.exit(0);
})();
