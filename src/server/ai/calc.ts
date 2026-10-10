import "server-only";
import { all, create } from "mathjs";

/**
 * The calculator the model can lean on: exact arithmetic, percentages, units, statistics, matrices, derivatives, simplification.
 * Models slip on long arithmetic; this never does. An expression may only compute: the functions that load code or evaluate other
 * text are refused before anything runs (mathjs's expression parser already blocks property tricks), and the length is capped.
 */
const math = create(all);
const FORBIDDEN = /\b(import|createUnit|evaluate|parse|compile|resolve|reviver|chain|help|typed|config|reset|expression|eval|Function|constructor|prototype|__proto__)\b/i;

const MAX_LEN = 300;

export type CalcResult = { ok: true; result: string } | { ok: false; error: string };

/** Arabic digits and punctuation → what mathjs reads («٣٫٥ × ٢» → «3.5 * 2»). */
export function normaliseExpression(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٫]/g, ".")
    .replace(/[٬,](?=\d{3}\b)/g, "") // thousands separators
    .replace(/[×✕]/g, "*")
    .replace(/[÷]/g, "/")
    .replace(/[−–]/g, "-")
    .replace(/√\s*\(?([\d.]+)\)?/g, "sqrt($1)")
    .replace(/π/g, "pi")
    .trim();
}

export function calculate(expression: string): CalcResult {
  const expr = normaliseExpression(expression);
  if (!expr) return { ok: false, error: "empty expression" };
  if (FORBIDDEN.test(expr)) return { ok: false, error: "that function is not allowed" };
  if (expr.length > MAX_LEN) return { ok: false, error: `expression too long (max ${MAX_LEN} characters)` };
  try {
    const value = math.evaluate(expr);
    if (typeof value === "function") return { ok: false, error: "not a value" };
    const text = math.format(value, { precision: 14, notation: "auto", lowerExp: -9, upperExp: 15 });
    if (text.length > 600) return { ok: false, error: "result too long" };
    return { ok: true, result: text };
  } catch (e) {
    return { ok: false, error: (e as Error).message.slice(0, 160) };
  }
}
