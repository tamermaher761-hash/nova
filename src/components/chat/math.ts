const ARABIC = /[؀-ۿ]/;
/** Arabic words (optionally wrapped in \text{…}) inside a formula. */
const ARABIC_RUN = /(\\(?:text|mathrm|mbox|textbf)\{[^{}]*[؀-ۿ][^{}]*\}|[؀-ۿ][؀-ۿ\s]*)/;
const WRAPPER = /^\\(?:text|mathrm|mbox|textbf)\{|\}$/g;

/**
 * KaTeX has no Arabic glyph metrics (it logs "No character metrics" and sizes them wrongly), so Arabic words that a model
 * put INSIDE a formula ("x = 2 \text{ أو } x = 3") are moved outside: formula, plain Arabic text, formula.
 */
function splitArabic(math: string, display: boolean): string {
  const wrap = (m: string) => (display ? `\n\n$$\n${m}\n$$\n\n` : `$$${m}$$`);
  if (!ARABIC.test(math) || /\\begin\{/.test(math)) return wrap(math.trim());
  return math
    .split(ARABIC_RUN)
    .map((tok) => {
      if (!tok.trim()) return "";
      if (ARABIC.test(tok)) return ` ${tok.replace(WRAPPER, "").trim()} `;
      const m = tok.replace(/\\[;,:!]\s*$/, "").replace(/^\s*\\[;,:!]/, "").trim(); // spacing commands left dangling by the split
      return m ? wrap(m) : "";
    })
    .join("");
}

/**
 * Models write math as \( … \), \[ … \] or $ … $. Normalise all of them to remark-math's `$$` form, with the same
 * guard Pandoc uses for `$`: the opener must not be followed by a space and the closer must not be followed by a digit
 * — so "5$ و 10$" (prices) stays text. Display math gets its own block.
 */
export function prepMath(text: string): string {
  return text
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m: string) => splitArabic(m, true))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m: string) => splitArabic(m, false))
    .replace(/(?<![\\$\w])\$(?![\s$])([^$\n]*?[^\s$\\])\$(?![\d$\w])/g, (_, m: string) => splitArabic(m, false));
}
