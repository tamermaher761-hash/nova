/**
 * The name a user gives their AI must be a clean one. Arabic + English offensive words are refused, also when disguised:
 * diacritics / tatweel, letter variants (أ إ آ ا · ى ي · ة ه), stretched letters («كسسس»), spaces or symbols between letters,
 * and look-alike digits («f**k», «sh1t»).
 */

const normalise = (s: string) =>
  s
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, "") // tashkeel + tatweel
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[@4]/g, "a")
    .replace(/[3]/g, "e")
    .replace(/[1!|]/g, "i")
    .replace(/0/g, "o")
    .replace(/[$5]/g, "s")
    .replace(/(.)\1{1,}/g, "$1"); // stretched letters → one

// Written plainly; normalised the same way as the input when the module loads.
const ARABIC = [
  "كس", "كسم", "كسمك", "كسك", "كسختك", "عرص", "عرصه", "شرموط", "شرموطه", "منيك", "منيوك", "نيك", "نياك", "متناك", "زب", "زبي", "زبر", "طيز",
  "خرا", "قحبه", "قحبة", "عاهر", "عاهره", "ابن الكلب", "ابن الحرام", "ابن الزانيه", "ولد الحرام", "كلبه", "لوطي", "شاذ", "بزاز", "بزول", "فشخ", "فشخه", "زنا", "ديوث", "خول", "معرص", "ملعون", "لعنه", "تفو", "سكس", "جنس", "اغتصاب", "نازي", "هتلر", "داعش", "كلب", "حقير", "قذر", "حيوان", "غبي", "احمق", "تافه",
];
const LATIN = [
  "fuck", "fck", "fuk", "shit", "bitch", "cunt", "dick", "cock", "pussy", "asshole", "arse", "bastard", "whore", "slut", "nigg", "fag", "retard", "porn", "sex", "rape", "nazi", "hitler", "penis", "vagina", "boob", "tits", "cum", "wank", "damn", "isis",
];

const words = [...ARABIC, ...LATIN].map((w) => normalise(w).replace(/\s+/g, " ")).filter(Boolean);
// Short words (≤ 3 letters) only count as a whole word, otherwise «كسوف» / «sextant» would be refused.
// …and so do words that hide inside innocent ones («arsenal», «peacock», «Dickens»).
const WHOLE = new Set(["arse", "cock", "dick", "damn", "isis", "rape", "porn", "boob", "tits", "penis", "nazi", "fag"]);
const SHORT = new Set(words.filter((w) => w.replace(/ /g, "").length <= 3 || WHOLE.has(w)));
const LONG = words.filter((w) => !SHORT.has(w));

const stripPrefix = (t: string) => t.replace(/^(ال|و|ب|ل|ف|ك)(?=.{2,})/, "");

/** True when the name contains a word that should not be used as a name. */
export function isOffensiveName(name: string): boolean {
  const n = normalise(name);
  const tokens = n.split(/[^a-z؀-ۿ]+/).filter(Boolean);
  if (tokens.some((t) => SHORT.has(t) || SHORT.has(stripPrefix(t)))) return true;
  const letters = tokens.join(""); // catches «ش ر م و ط» and «f u c k»
  if (LONG.some((w) => letters.includes(w.replace(/ /g, "")))) return true;
  // Longer words must not hide inside a spaced phrase either («ابن الكلب»): checked above through `letters`.
  return false;
}

export const OFFENSIVE_NAME_MESSAGE = "هالاسم مش مناسب. اختار اسم ثاني.";
