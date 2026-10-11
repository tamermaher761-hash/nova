/**
 * Which memories ride along with THIS message. Pure + deterministic (no LLM, no embeddings):
 * Arabic-dialect-aware word overlap decides relevance, so most turns carry a handful of
 * memories instead of all of them. Nothing is deleted — only what's sent this turn.
 *
 *  • ≤ SEND_ALL memories → send them all (nothing to save, nothing to risk).
 *  • "what do you know about me / remember / forget" style messages → send the full list.
 *  • otherwise → the relevant ones first, then the core ones (identity, routines, people) up to the cap.
 */
type Mem = { id: string; content: string; category: string; updatedAt?: string };

export const SEND_ALL = 12;
export const MAX_SELECTED = 14;
/** Nothing in the message points at a memory (small talk, "تمام"): only the identity-level few. */
export const CORE_ONLY = 8;
/** Memory ids are only needed to forget something; every other turn saves ~4 tokens per memory by leaving them out. */
export const needsMemoryIds = (query: string) => ABOUT_MEMORY.test(query);
export const MAX_FULL = 40;

/** Messages that are *about* the memory itself need the whole list (ids included, for forget/update). */
const ABOUT_MEMORY = /بتعرف|بتعرفني|عني|ذاكرة|ذكريات|تذكّر|تذكر|انسى|إنسى|احفظ|شو (حافظ|بتتذكر)|remember|forget|what do you know/i;

/** Importance when nothing matches the message: who they are > routines/people > goals/preferences > the rest. */
const CATEGORY_WEIGHT: Record<string, number> = { FACT: 6, RELATIONSHIP: 4, ROUTINE: 4, GOAL: 3, PREFERENCE: 3, EPISODE: 2, OTHER: 1 };
/** Identity-defining facts (name, age, home, job, family) are never crowded out by chatty ones. */
const IDENTITY = /(اسمه|اسمها|اسمي|عمره|عمرها|ساكن|بيسكن|بتسكن|بيشتغل|بتشتغل|بيدرس|بتدرس|متزوج|متجوز|خاطب|عنده (ولاد|بنت|ابن)|من (عمان|اربد|الزرقاء|مدينة)|name is|lives in|works as)/i;

const DIACRITICS = /[ً-ٰٟـ]/g;
const PREFIXES = ["وال", "بال", "كال", "فال", "لل", "ال", "و", "ب", "ل", "ك", "ف"];
const SUFFIXES = ["هم", "كم", "نا", "ها", "ات", "ون", "ين", "ي", "ك", "ه", "ة", "ا"];

/** Letter-level normalisation: diacritics, alef/yaa/taa-marbuta variants, stretched letters ("اخويي" → "اخوي"). */
export function norm(word: string): string {
  return word.toLowerCase().replace(DIACRITICS, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/ة/g, "ه").replace(/([يوا])\1+/g, "$1");
}

/**
 * Entities / topics people refer to in many spellings and dialect forms. Every form maps to ONE token,
 * so "أخوي", "أخوه", "اخويي", "أخي", "أخوك" all point at the same entity — in the message and in the memory.
 */
const ALIAS_GROUPS: Record<string, string[]> = {
  "ent:brother": ["اخ", "اخي", "اخوي", "اخوه", "اخوك", "اخوها", "اخونا", "اخوان", "اخوه", "اخواني"],
  "ent:sister": ["اخت", "اختي", "اختو", "اختك", "اختها", "اخوات", "اخواتي"],
  "ent:mother": ["ام", "امي", "امو", "امك", "امها", "ماما", "والدتي", "والده", "ماميتي"],
  "ent:father": ["اب", "ابو", "ابوي", "ابوه", "ابوك", "بابا", "بابي", "والدي", "والد"],
  "ent:wife": ["مرتي", "مراتي", "مرته", "زوجتي", "زوجته", "خطيبتي", "خطيبته", "حرمتي"],
  "ent:husband": ["جوزي", "زوجي", "زوجها", "بعلي", "جوزها", "خطيبي"],
  "ent:friend": ["صاحبي", "صاحبتي", "صديقي", "صديقتي", "رفيقي", "رفيقتي", "اصحابي", "اصدقائي", "صاحبه", "صديقه"],
  "ent:child": ["ولادي", "اولادي", "ابني", "بنتي", "ابنتي", "ولدي", "طفلي", "اطفالي", "ابنه", "بنته", "ولاده", "اولاده"],
  "ent:grand": ["جدي", "جدتي", "تيتا", "ستي", "سيدي", "جده", "جدته"],
  "ent:relative": ["خالي", "خالتي", "عمي", "عمتي", "خالو", "عمو", "خاله", "خالته", "عمه", "عمته", "ابن عمي"],
  "ent:boss": ["مديري", "مديرتي", "بوسي", "رئيسي", "مديره"],
  "ent:pet": ["قطتي", "كلبي", "قطه", "كلب", "حيوان"],
  "topic:work": ["شغل", "شغلي", "دوام", "وظيفه", "عمل", "مكتب", "شركه", "بشتغل", "يشتغل", "بيشتغل", "اشتغل"],
  "topic:study": ["جامعه", "دراسه", "دروس", "تخصص", "امتحان", "محاضره", "بدرس", "يدرس", "بيدرس", "ادرس", "مدرسه", "كليه", "طالب"],
  "topic:food": ["اكل", "طعام", "وجبه", "اكله", "اكلات", "مطعم", "غداء", "عشاء", "فطور", "طبخ", "بياكل", "ياكل", "حمميه", "دايت", "حميه"],
  "topic:drink": ["قهوه", "شاي", "عصير", "نسكافيه", "كابتشينو", "مشروب", "ماء", "ميه"],
  "topic:sleep": ["نوم", "نايم", "سهر", "سهران", "استيقاظ", "بنام", "ينام", "بصحى", "يصحى", "صحيان"],
  "topic:sport": ["رياضه", "جيم", "نادي", "تمرين", "جري", "مشي", "كوره", "سباحه", "يركض", "بلعب"],
  "topic:travel": ["سفر", "رحله", "مسافر", "سياحه", "اجازه", "عطله"],
  "topic:home": ["بيت", "بيتي", "سكن", "ساكن", "بسكن", "يسكن", "بيسكن", "عنوان", "منزل", "شقه"],
  "topic:birthday": ["ميلاد", "عيد ميلاد", "كبرت"],
  "topic:music": ["موسيقى", "اغنيه", "اغاني", "اسمع", "يسمع", "مغني"],
  "topic:goal": ["هدف", "هدفي", "حلم", "حلمي", "طموح", "بدي اتعلم"],
};
const ALIAS = new Map<string, string>();
for (const [token, words] of Object.entries(ALIAS_GROUPS)) for (const w of words) if (!w.includes(" ")) ALIAS.set(norm(w), token);

function stripClitics(w: string): string {
  for (const p of PREFIXES) if (w.length - p.length >= 3 && w.startsWith(p)) { w = w.slice(p.length); break; }
  for (const x of SUFFIXES) if (w.length - x.length >= 3 && w.endsWith(x)) { w = w.slice(0, -x.length); break; }
  return w;
}

/** Entity token if the word is a known alias (also after dropping a clitic prefix: "لأخوي" → اخوي), else a cheap stem. */
export function stem(word: string): string {
  const w = norm(word);
  const hit = ALIAS.get(w) ?? (w.length > 3 ? ALIAS.get(w.replace(new RegExp("^(" + PREFIXES.join("|") + ")"), "")) : undefined);
  return hit ?? stripClitics(w);
}

const STOP = new Set(["انا", "انت", "هاد", "هاي", "هذا", "هذه", "شو", "ليش", "كيف", "وين", "متي", "بدي", "فيني", "عندي", "مع", "من", "الي", "علي", "في", "عن", "the", "and", "for", "you", "with"]);

export function keywords(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 2) continue;
    const s = stem(raw);
    if (s.startsWith("ent:") || s.startsWith("topic:")) out.add(s);
    else if (raw.length >= 3 && s.length >= 3 && !STOP.has(s)) out.add(s);
  }
  return out;
}

/** Overlap score: exact stem match = 2, one stem containing the other (≥4 chars) = 1. */
function score(memWords: Set<string>, queryWords: Set<string>): number {
  let n = 0;
  for (const m of memWords) {
    if (queryWords.has(m)) { n += 2; continue; }
    if (m.length < 4 || m.includes(":")) continue; // entity tokens match exactly only
    for (const q of queryWords) if (q.length >= 4 && !q.includes(":") && (m.startsWith(q) || q.startsWith(m))) { n += 1; break; }
  }
  return n;
}

/** Most relevant first — also used to trim the "already known" list in memory extraction. */
export function rankByRelevance<T extends { content: string }>(items: T[], query: string): { item: T; score: number }[] {
  const q = keywords(query);
  return items.map((item) => ({ item, score: q.size ? score(keywords(item.content), q) : 0 }));
}

/** `small`: a tighter budget for plain chat (4 identity-level memories, up to 8 relevant ones) — see the token diet. */
export function selectMemories<T extends Mem>(memories: T[], query: string, opts: { small?: boolean } = {}): T[] {
  const coreOnly = opts.small ? 4 : CORE_ONLY;
  const maxSelected = opts.small ? 8 : MAX_SELECTED;
  if (memories.length <= (opts.small ? coreOnly : SEND_ALL)) return memories;
  if (ABOUT_MEMORY.test(query)) return memories.slice(0, MAX_FULL);

  const ranked = rankByRelevance(memories, query);
  const relevant = ranked.filter((r) => r.score > 0).sort((a, b) => b.score - a.score);
  const cap = relevant.length ? maxSelected : coreOnly;
  const picked = new Set<string>(relevant.slice(0, maxSelected - (opts.small ? 2 : 4)).map((r) => r.item.id)); // keep a few slots for core context
  // Leftover slots: most important first (category + identity), newer wins ties (the list arrives newest-first).
  const core = memories
    .map((m, i) => ({ m, w: (CATEGORY_WEIGHT[m.category] ?? 1) + ((m.category === "FACT" || m.category === "ROUTINE") && IDENTITY.test(m.content) ? 3 : 0) + (1 - i / memories.length) }))
    .sort((x, y) => y.w - x.w)
    .map((x) => x.m);
  for (const m of core) {
    if (picked.size >= cap) break;
    picked.add(m.id);
  }
  return memories.filter((m) => picked.has(m.id)); // original order (newest first) → stable text for similar turns
}
