/**
 * Measures what each message carries, BEFORE (original behaviour, `full: true`) vs AFTER (relevance-based),
 * on a realistic seeded user, with a real tokenizer (o200k — the family gpt-oss uses; counts are close, not provider-exact).
 *
 *   npx tsx --conditions=react-server scripts/measure-context.ts
 */
import { setupTestDatabase } from "../src/test/db";
setupTestDatabase();

import { encode } from "gpt-tokenizer/encoding/o200k_base";
const tok = (s: string) => encode(s).length;

async function main() {
  const { seedProfile, NOW } = await import("../src/test/profile");
  const { db } = await import("../src/server/db/client");
  const { buildPrompt, withContext } = await import("../src/server/ai/prompt");
  const { buildTools, forModel } = await import("../src/server/ai/tools");
  const { recentExchange } = await import("../src/server/ai/agent");
  const { z } = await import("zod");

  const u = await db.user.create({ data: { name: "Maher", email: "measure@nova.test" } });
  const { ctx, conversationId } = await seedProfile(u.id);
  const c = { ...ctx, name: "Maher" };
  const summary = (await db.conversation.findUniqueOrThrow({ where: { id: conversationId } })).summary;

  // Static, cached part: system prompt + tool definitions.
  const tools = buildTools(c, { conversationId, confirmationMode: "SMART", autoMemory: true });
  const toolDefs = Object.entries(tools).map(([name, t]) => ({
    name,
    description: (t as { description?: string }).description,
    parameters: z.toJSONSchema((t as unknown as { inputSchema: import("zod").ZodType }).inputSchema),
  }));
  const toolsTokens = tok(JSON.stringify(toolDefs));
  const { system } = await buildPrompt(c, { conversationSummary: summary, query: "x" });
  const systemTokens = tok(system);

  // [message, previous exchange (for short replies)]
  const SCENARIOS: [string, string][] = [
    ["مرحبا", ""],
    ["تمام", ""],
    ["شو بتعرف عني؟", ""],
    ["شو عندي بكرا؟", ""],
    ["ضيفلي موعد عند الدكتور يوم الأحد الساعة 5", ""],
    ["أجّل موعد الدكتور لبعد بكرا الساعة 11", ""],
    ["ضيفلي مهمة أشتري خبز", ""],
    ["شو مهامي؟", ""],
    ["كيف ماشي هدف السباحة؟", ""],
    ["رتبلي يومي بكرا", ""],
    ["أنا بشتغل من 9 للـ5", ""],
    ["شو الأكل اللي بحبه أخوي؟", ""],
    ["كيفك اليوم؟ مضغوط شوي من الدراسة", ""],
    ["نعم", "هل موعد الدكتور بكرا الساعة 10 لساه قائم؟"],
  ];

  type Row = { msg: string; before: Record<string, number>; after: Record<string, number>; beforeTot: number; afterTot: number };
  const rows: Row[] = [];
  for (const [msg, recent] of SCENARIOS) {
    const b = await buildPrompt(c, { conversationSummary: summary, query: msg, recent, full: true });
    const a = await buildPrompt(c, { conversationSummary: summary, query: msg, recent });
    const measure = (r: typeof a) => ({ dynamic: tok(withContext(r.context, msg)) - tok(msg), user: tok(msg) });
    const bm = measure(b);
    const am = measure(a);
    rows.push({ msg, before: bm, after: am, beforeTot: bm.dynamic, afterTot: am.dynamic });
  }

  // Assumed conversation shape for one representative request: ~10 earlier messages (cached), the previous turn's
  // 2 messages are NEW to the cache on this request (≈ 90 tokens), plus the dynamic context and the user message.
  const PREV_TURN = 90;
  const avg = (xs: number[]) => Math.round(xs.reduce((s, x) => s + x, 0) / xs.length);
  console.log(`\nSTATIC (cached prefix)   system prompt ≈ ${systemTokens} tok · tool definitions ≈ ${toolsTokens} tok · total ≈ ${systemTokens + toolsTokens}`);
  console.log(`\nDYNAMIC CONTEXT per message (tokens, real tokenizer)   before → after`);
  for (const r of rows) console.log(`  ${r.msg.padEnd(44)} ${String(r.beforeTot).padStart(5)} → ${String(r.afterTot).padStart(5)}   (${Math.round((1 - r.afterTot / r.beforeTot) * 100)}% less)`);
  const b = avg(rows.map((r) => r.beforeTot));
  const a = avg(rows.map((r) => r.afterTot));
  console.log(`  ${"AVERAGE".padEnd(44)} ${String(b).padStart(5)} → ${String(a).padStart(5)}   (${Math.round((1 - a / b) * 100)}% less)`);
  const userAvg = avg(rows.map((r) => r.after.user));
  console.log(`\nUNCACHED INPUT per chat request (dynamic ctx + user msg + prev turn not yet cached)`);
  console.log(`  before ≈ ${b + userAvg + PREV_TURN} tok   after ≈ ${a + userAvg + PREV_TURN} tok`);

  // One representative request, section by section.
  for (const msg of ["شو عندي بكرا؟", "مرحبا"]) {
    const a2 = await buildPrompt(c, { conversationSummary: summary, query: msg });
    const b2 = await buildPrompt(c, { conversationSummary: summary, query: msg, full: true });
    console.log(`\nSECTIONS for «${msg}» (est. tokens) — after / before`);
    const keys = ["time", "calendar", "location", "waiting", "memories", "goals", "events", "tasks", "reminders", "hidden"] as const;
    for (const k of keys) console.log(`  ${k.padEnd(10)} ${String(a2.sizes[k] ?? 0).padStart(4)} / ${String(b2.sizes[k] ?? 0).padStart(4)}`);
    console.log(`  summary(in system, cached) ${a2.sizes.summary}   dynamic total ${a2.sizes.dynamic} / ${b2.sizes.dynamic}`);
    console.log(`\n--- context sent for «${msg}» ---\n${a2.context}\n---`);
  }

  // Tool results: what the model used to get vs gets now.
  const run = async (name: keyof typeof tools, input: object) => {
    const raw = await (tools[name] as unknown as { execute: (i: object, o: object) => Promise<unknown> }).execute(input, { toolCallId: "m", messages: [] });
    return { before: tok(JSON.stringify(raw)), after: tok(JSON.stringify(forModel(raw))) };
  };
  console.log(`\nTOOL RESULTS (tokens) before → after`);
  const T: [keyof typeof tools, object][] = [
    ["get_agenda", { from_date: "2026-10-09", to_date: "2026-10-15" }],
    ["list_tasks", { view: "all" }],
    ["search_events", { query: "محاضرة" }],
    ["list_goals", {}],
    ["list_reminders", {}],
    ["create_task", { title: "اختبار قياس", due_date: "2026-10-12" }],
    ["create_event", { title: "قياس موعد", date: "2026-10-30", time: "10:00" }],
  ];
  for (const [n, i] of T) {
    const r = await run(n, i);
    console.log(`  ${String(n).padEnd(16)} ${String(r.before).padStart(5)} → ${String(r.after).padStart(5)}`);
  }
  console.log("\n(recentExchange sample:", JSON.stringify(recentExchange([])), "NOW", NOW.toISOString(), ")");
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
