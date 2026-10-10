import type { UIMessage } from "ai";

/**
 * What the model gets of the earlier conversation — as little as keeps the thread:
 *  • only the last few messages (older ones live in the rolling summary and in search_history),
 *  • tool calls collapse to one short line ("[✓ أضفت موعد…]") — the model never sees raw tool JSON again,
 *  • older long answers are cut (the latest answer is always whole, so "اشرح الخطوة الأخيرة" works).
 */
const OLD_ASSISTANT_CHARS = 600;
const OLD_USER_CHARS = 1200;

const clip = (text: string, max: number) => {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(40, cut.lastIndexOf(" ")))}…`;
};

function toolLine(part: UIMessage["parts"][number]): string | null {
  const p = part as { type: string; state?: string; output?: unknown; input?: { question?: string } };
  if (!p.type.startsWith("tool-")) return null;
  const name = p.type.slice(5);
  if (p.state !== "output-available") return ""; // a call that never finished: nothing to say
  if (name === "ask_user") return p.input?.question ? `[سألتك: ${p.input.question}]` : "";
  const out = p.output as { message?: unknown; status?: unknown; error?: unknown } | undefined;
  if (typeof out?.message === "string") return `[✓ ${out.message}]`;
  if (out?.status === "needs_confirmation") return "[طلبت تأكيدك]";
  if (out?.error) return `[${name}: ما نفّذت (${String(out.error)})]`;
  return `[${name}]`;
}

export function toModelHistory(history: UIMessage[], max: number): UIMessage[] {
  const recent = history.slice(-max);
  const lastAssistant = recent.map((m) => m.role).lastIndexOf("assistant");
  const lastUser = recent.map((m) => m.role).lastIndexOf("user");
  return recent
    .map((m, i) => {
      const parts: UIMessage["parts"] = [];
      for (const part of m.parts) {
        if (part.type === "text") {
          const cap = m.role === "assistant" ? (i === lastAssistant ? Infinity : OLD_ASSISTANT_CHARS) : i === lastUser ? Infinity : OLD_USER_CHARS;
          if (part.text.trim()) parts.push({ ...part, text: clip(part.text, cap) });
          continue;
        }
        const line = toolLine(part);
        if (line) parts.push({ type: "text", text: line });
      }
      // merge neighbouring text parts so one message = one block of text
      const merged: UIMessage["parts"] = [];
      for (const part of parts) {
        const prev = merged[merged.length - 1];
        if (prev?.type === "text" && part.type === "text") merged[merged.length - 1] = { type: "text", text: `${prev.text}\n${part.text}` };
        else merged.push(part);
      }
      return { ...m, parts: merged };
    })
    .filter((m) => m.parts.length);
}
