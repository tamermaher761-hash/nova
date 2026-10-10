import { EN } from "./en";
import type { Locale } from "./locales";

export type Vars = Record<string, string | number>;
export type T = (text: string, vars?: Vars) => string;

const ARABIC = /[؀-ۿ]/;
const fill = (out: string, vars?: Vars) => (vars ? out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : out);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Sentences made on the server already have their numbers and names filled in («أضفت مهمة: شراء حليب»). The templated keys
// («أضفت مهمة: {title}») are turned into patterns so those can be translated too. A key needs real words around its placeholders
// (at least 4 Arabic letters of fixed text, 8 if the key starts with a placeholder; the longest fixed text is tried first), or «{a}: {b}» would swallow everything.
let patterns: { re: RegExp; names: string[]; en: string; weight: number }[] | null = null;
function dynamicPatterns() {
  if (patterns) return patterns;
  patterns = [];
  for (const [ar, en] of Object.entries(EN)) {
    if (!ar.includes("{")) continue;
    const fixed = ar.replace(/\{\w+\}/g, "");
    const letters = (fixed.match(/[؀-ۿ]/g) ?? []).length;
    if (letters < (ar.startsWith("{") ? 8 : 4)) continue; // fixed words at the start identify a sentence; a leading placeholder needs more
    const names: string[] = [];
    const src = ar
      .split(/(\{\w+\})/)
      .map((part) => {
        const m = /^\{(\w+)\}$/.exec(part);
        if (m) {
          names.push(m[1]);
          return "(.+?)";
        }
        return escapeRe(part);
      })
      .join("");
    patterns.push({ re: new RegExp(`^${src}$`), names, en, weight: letters });
  }
  patterns.sort((a, b) => b.weight - a.weight);
  return patterns;
}

/**
 * The Arabic sentence IS the key: Arabic shows as written, English comes from the dictionary (en.ts) and falls back to the Arabic
 * when a sentence has no translation yet. `{name}` placeholders are filled from `vars` in both languages.
 */
export function translate(locale: Locale, text: string, vars?: Vars): string {
  if (locale !== "en") return fill(text, vars);
  const hit = EN[text];
  if (hit !== undefined) return fill(hit, vars);
  if (!vars && ARABIC.test(text)) {
    for (const p of dynamicPatterns()) {
      const m = p.re.exec(text);
      if (m) return fill(p.en, Object.fromEntries(p.names.map((n, i) => [n, m[i + 1]])));
    }
  }
  return text;
}

export const makeT = (locale: Locale): T => (text, vars) => translate(locale, text, vars);
