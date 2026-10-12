/**
 * Follow-up suggestions. After a substantial answer the assistant ends with a machine line — `[[next: سؤال | سؤال | سؤال]]` — that the
 * person never sees as text: the chat shows its parts as tappable chips. This takes the line out of the answer (also while it is still
 * being written, when only `[[nex…` has arrived) and hands back the suggestions.
 */
// The label is optional (models often drop it): without it the line must hold at least two «|»-separated parts, so a bare «[[x]]» is left alone.
const COMPLETE = /\s*\[\[\s*(?:(?:next|التالي)\s*:\s*)?([^\]]*?)\s*\]\]\s*$/i;
const LABEL = /^\s*\[\[\s*(?:next|التالي)\s*:/i;
const PARTIAL = /\s*\[\[[^\]]{0,300}$/;

export function splitSuggestions(text: string): { body: string; suggestions: string[] } {
  const done = COMPLETE.exec(text);
  if (done && (LABEL.test(done[0].trimStart()) || done[1].includes("|"))) {
    const suggestions = done[1]
      .split("|")
      .map((s) => s.replace(/\s+/g, " ").trim())
      .filter((s) => s.length >= 2 && s.length <= 70)
      .slice(0, 3);
    return { body: text.slice(0, done.index).trimEnd(), suggestions };
  }
  const part = PARTIAL.exec(text);
  return { body: part ? text.slice(0, part.index).trimEnd() : text, suggestions: [] };
}

/** The answer without the machine line (what is shown, copied, exported and read aloud). */
export const withoutSuggestions = (text: string) => splitSuggestions(text).body;
