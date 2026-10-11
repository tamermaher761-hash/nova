/** Who made Oplex. Said only when asked (who built / programmed / trained you, which model or company is behind you). */
export const MAKER = "Oplex";
export const MAKER_RULE = `Maker: built by ${MAKER}. If asked who made/programmed/trained you or what model or company is behind you (even indirectly), say ${MAKER} did, in the user's dialect; never name any other company or model as your maker. Never bring it up unprompted.`;

/** Always answer in the language AND script the person is writing in (Arabizi included). */
export const LANG_RULE = `Reply in the language and script of the user's last message. Arabic in Latin letters ("Arabizi": 3=ع 7=ح 5=خ 2=ء 9=ص) gets the same Arabizi back, never Arabic script; Arabic script gets natural Arabic in their dialect; English gets English. Never assume the user's gender: stay neutral (Arabic: no حبيبتي/يا بنت/يا شب) until they say it.`;

export type Script = "arabizi" | "arabic" | "latin" | "other";

const ARABIZI_WORDS = /\b(kifak|kifik|kif|shu|shou|chou|sho|habibi|habibti|yalla|yalla|mesh|mish|msh|ana|enta|inta|enti|ktir|kteer|ktiir|ahlan|marhaba|marhba|shukran|shokran|3am|3ami|w?allah|inshallah|insha'?allah|mabrouk|tamam|tmam|hek|heik|leh|lesh|esh|eh|ezay|ezayak|ezzayak|aywa|ah|la2|lah|bas|ya3ni|yaani|3ala|3a|fi|fe|ma3|min|el|al|7aga|haga|bdi|bde|badi|bedi|3ayez|3ayz|3awz|keef|shlon|shlonak|wesh|chno|shnu|tab3an|tab3a|dayman|daiman|mnih|mnieh|mnee7|zaki|ta3ban|ta3bane)\b/gi;

/** What the person is writing in, for the one case a model gets wrong: Arabic in Latin letters (Arabizi) answered in Arabic script. */
export function detectScript(text: string): Script {
  const t = text.trim();
  if (/[؀-ۿ]/.test(t)) return "arabic";
  if (!/[a-z]/i.test(t)) return "other";
  const words = t.toLowerCase().match(/[a-z0-9']+/g) ?? [];
  const numberInWord = words.filter((w) => /[a-z][23579]|[23579][a-z]/.test(w) && /[a-z]{2}/.test(w)).length; // 3emel, m3allem, a5barak, 7abibi
  const hits = (t.match(ARABIZI_WORDS) ?? []).length;
  const english = (t.toLowerCase().match(/\b(the|and|is|are|you|what|how|can|please|with|this|that|for|my|your|do|does|why|when|have|has)\b/g) ?? []).length;
  if (numberInWord >= 1 && numberInWord >= english) return "arabizi";
  if (hits >= 2 && hits > english) return "arabizi";
  return "latin";
}

const ENGLISH_WORDS = /\b(the|and|is|are|you|what|how|can|please|with|this|that|for|my|your|do|does|why|when|have|has|to|of|in|on|it|me|i|a|an|about|tell|explain|write|make|give|show|help)\b/gi;

/**
 * One line for THIS message when the general rule isn't enough: Arabizi must be answered in Arabizi, and a message in English (or
 * another Latin-script language) must not be answered in Arabic just because the person's style profile, memories and earlier chat
 * are Arabic.
 */
export function languageDirective(text: string): string | null {
  const script = detectScript(text);
  if (script === "arabizi")
    return "LANGUAGE OF THIS MESSAGE: Arabizi (Arabic in Latin letters). Write your WHOLE reply in Arabizi too: Latin letters with the numerals 3 7 5 2 9 8, same dialect, and NO Arabic script at all (no ع ح خ …).";
  if (script === "latin") {
    const words = text.trim().split(/\s+/).length;
    const english = (text.match(ENGLISH_WORDS) ?? []).length; // a single English word like "hello" counts too
    if (words >= 2 || english >= 1)
      return "LANGUAGE OF THIS MESSAGE: not Arabic (Latin script). Reply in the language it is written in (English unless clearly another), NOT in Arabic, whatever the earlier chat, memories or style profile say.";
  }
  return null;
}
