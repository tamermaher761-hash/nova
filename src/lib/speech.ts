/**
 * Turns an answer (Markdown + LaTeX) into something a voice can read: no symbols spelled out, formulas said in words.
 * Pure text → text, so it is easy to test; the browser's speechSynthesis does the talking.
 */
const WORDS: [RegExp, string][] = [
  [/\\pm/g, " زائد أو ناقص "],
  [/\\(?:Rightarrow|rightarrow|to|implies)/g, " إذن "],
  [/\\(?:times|cdot)/g, " ضرب "],
  [/\\div/g, " قسمة "],
  [/\\(?:leq?|leqslant)/g, " أصغر من أو يساوي "],
  [/\\(?:geq?|geqslant)/g, " أكبر من أو يساوي "],
  [/\\neq?/g, " لا يساوي "],
  [/\\approx/g, " يساوي تقريبا "],
  [/\\Delta/g, " دلتا "],
  [/\\pi/g, " باي "],
  [/\\infty/g, " ما لا نهاية "],
  [/\\(?:checkmark|surd)/g, " "],
  [/\\(?:quad|qquad|;|,|:|!|ldots|cdots)/g, " "],
];

function braced(s: string, from: number): [string, number] | null {
  if (s[from] !== "{") return null;
  let depth = 0;
  for (let i = from; i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}" && --depth === 0) return [s.slice(from + 1, i), i + 1];
  }
  return null;
}

/** One formula → words ("x^{2} - 5x + 6 = 0" → "x تربيع ناقص 5x زائد 6 يساوي 0"). */
export function formulaToWords(tex: string): string {
  let s = tex;
  // \frac{a}{b}, \sqrt{x}, \boxed{x}, \text{...}, \displaystyle — innermost-first until nothing changes
  for (let guard = 0; guard < 12; guard++) {
    const before = s;
    s = s.replace(/\\(?:d|t)?frac/g, "\\frac");
    let out = "";
    for (let i = 0; i < s.length; ) {
      if (s.startsWith("\\frac", i)) {
        const a = braced(s, i + 5);
        const b = a ? braced(s, a[1]) : null;
        if (a && b) {
          out += ` ${a[0]} على ${b[0]} `;
          i = b[1];
          continue;
        }
      }
      if (s.startsWith("\\sqrt", i)) {
        const a = braced(s, i + 5);
        if (a) {
          out += ` جذر ${a[0]} `;
          i = a[1];
          continue;
        }
      }
      const unwrap = /^\\(?:boxed|text|mathrm|mathbf|textbf|left|right|displaystyle)/.exec(s.slice(i));
      if (unwrap) {
        const a = braced(s, i + unwrap[0].length);
        if (a) {
          out += ` ${a[0]} `;
          i = a[1];
        } else i += unwrap[0].length;
        continue;
      }
      out += s[i++];
    }
    s = out;
    if (s === before) break;
  }
  for (const [re, w] of WORDS) s = s.replace(re, w);
  s = s
    .replace(/\^\{?2\}?/g, " تربيع ")
    .replace(/\^\{?3\}?/g, " تكعيب ")
    .replace(/\^\{([^}]*)\}/g, " أُس $1 ")
    .replace(/\^(\w)/g, " أُس $1 ")
    .replace(/_\{?(\w+)\}?/g, " $1 ")
    .replace(/\\[A-Za-z]+/g, " ") // any other command
    .replace(/[{}&]/g, " ")
    .replace(/=/g, " يساوي ")
    .replace(/\+/g, " زائد ")
    .replace(/[−–-]/g, " ناقص ")
    .replace(/[×*]/g, " ضرب ")
    .replace(/[÷/]/g, " على ")
    .replace(/</g, " أصغر من ")
    .replace(/>/g, " أكبر من ");
  return s.replace(/\s+/g, " ").trim();
}

export function speakable(markdown: string, locale: "ar" | "en" = "ar"): string {
  const words = (m: string): string => (locale === "ar" ? formulaToWords(m) : m.replace(/\\[a-zA-Z]+/g, " ").replace(/[{}^_]/g, " ").replace(/\s+/g, " ").trim());
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m: string) => `، ${words(m)}، `)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m: string) => ` ${words(m)} `)
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, m: string) => ` ${words(m)} `)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, "")
    .replace(/^\s*\|?[-:| ]{3,}\|?\s*$/gm, " ")
    .replace(/\|/g, "، ")
    .replace(/[*_`>~]/g, "")
    .replace(/[\p{Extended_Pictographic}️]/gu, "")
    .replace(/\s*\n\s*/g, ". ")
    .replace(/\s+/g, " ")
    .replace(/(?:\s*\.){2,}/g, ".")
    .trim();
}
