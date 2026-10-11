import { createHash } from "node:crypto";
import { DateTime } from "luxon";
import type { ExpenseCategory, ExpenseKind } from "@/generated/prisma/enums";

/**
 * Bank text message → an expense or an income. Pure and deterministic (no model): the formats of Jordanian banks and wallets, in Arabic and
 * English, are regular enough for rules; anything the rules cannot read is handed to the caller, which may ask a model.
 * What is kept is the amount, the place, the date and a hash of the text (to recognise the same message sent twice) — never the text itself.
 */
export type ParsedSms = { kind: ExpenseKind; amount: number; currency: string; merchant: string | null; category: ExpenseCategory; spentAt: Date; fingerprint: string };
export type SmsResult = ({ ok: true } & ParsedSms) | { ok: false; reason: "otp" | "no_amount" | "not_transaction" };

const INDIC = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN = "۰۱۲۳۴۵۶۷۸۹";
export const latinDigits = (s: string) => s.replace(/[٠-٩۰-۹]/g, (d) => String(INDIC.includes(d) ? INDIC.indexOf(d) : PERSIAN.indexOf(d))).replace(/٫/g, ".").replace(/٬/g, ",");

const CURRENCY: [RegExp, string][] = [
  [/^(jod|jd|دينار|دنانير|د\.أ|د\.ا|دينار أردني)$/i, "JOD"],
  [/^(usd|\$|دولار)$/i, "USD"],
  [/^(eur|€|يورو)$/i, "EUR"],
  [/^(sar|ريال)$/i, "SAR"],
  [/^(aed|درهم)$/i, "AED"],
  [/^(kwd)$/i, "KWD"],
  [/^(gbp|£|جنيه إسترليني)$/i, "GBP"],
  [/^(egp|جنيه)$/i, "EGP"],
];
const CUR_WORD = "JOD|JD|USD|EUR|SAR|AED|KWD|GBP|EGP|دينار أردني|دينار|دنانير|د\\.أ|د\\.ا|دولار|يورو|ريال|درهم|جنيه|\\$|€|£";
const NUM = "\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,3})?|\\d+(?:\\.\\d{1,3})?";
const BEFORE = new RegExp(`(${CUR_WORD})\\s*[:：]?\\s*(${NUM})`, "gi");
const AFTER = new RegExp(`(${NUM})\\s*(${CUR_WORD})`, "gi");
const LABELLED = new RegExp(`(?:بقيمة|بمبلغ|مبلغ|قيمة|amount|amt|total)\\s*[:：]?\\s*(${NUM})`, "gi");

const currencyCode = (w: string) => CURRENCY.find(([re]) => re.test(w.trim()))?.[1] ?? "JOD";
const money = (n: string) => Math.round(Number(n.replace(/,/g, "")) * 1000) / 1000;

/** The balance after the operation is not the amount of it. */
const BALANCE = /(?:balance|bal\b|avl|available|رصيد|الرصيد|المتاح|المتوفر)[^\d$€£]{0,25}$/i;

function findAmount(t: string): { amount: number; currency: string } | null {
  const hits: { at: number; amount: number; currency: string }[] = [];
  for (const re of [BEFORE, AFTER]) {
    re.lastIndex = 0;
    for (let m = re.exec(t); m; m = re.exec(t)) {
      const [num, cur] = re === BEFORE ? [m[2], m[1]] : [m[1], m[2]];
      hits.push({ at: m.index, amount: money(num), currency: currencyCode(cur) });
    }
  }
  LABELLED.lastIndex = 0;
  for (let m = LABELLED.exec(t); m; m = LABELLED.exec(t)) hits.push({ at: m.index, amount: money(m[1]), currency: "JOD" });
  const real = hits.filter((h) => h.amount > 0 && !BALANCE.test(t.slice(Math.max(0, h.at - 30), h.at))).sort((a, b) => a.at - b.at);
  return real[0] ?? null;
}

const OTP = /(otp|one[- ]?time|verification code|security code|رمز (?:التحقق|الدخول|الأمان|التفعيل)|كلمة (?:المرور|السر)|\bcode\b)/i;
const CREDIT_CARD = /(credit card|بطاقة (?:ال)?ائتمان\w*|credit limit)/gi;
const INCOME = /(إيداع|ايداع|تم استلام|استلمت|استلام|received|credited|credit of|salary|payroll|راتب|deposit(?:ed)?|حوالة واردة|incoming|refund|استرداد)/i;
const OUT = /(شراء|purchase|سحب|withdraw|debited|debit\b|خصم|دفع|payment|paid|تحويل|transfer|فاتورة|bill\b|pos\b|spent|مشتريات|sent)/i;

const MERCHANT_AFTER = /(?:\bat\b|@|لدى|عند|merchant\s*[:：]|التاجر\s*[:：]|المتجر\s*[:：]|من متجر|\bto\b|إلى|الى)\s+([^\n\r.,;]{2,50}?)(?=\s+(?:on|using|with|via|عبر|card|ref|reference|date|بتاريخ|بطاقة|باستخدام|رقم|بـ|في|ب)(?=\s|$)|\s+\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\s+\d{4}-\d{2}-\d{2}|[.,;\n\r]|$)/i;

const titleCase = (s: string) => (/^[A-Z0-9 &'*.\-]+$/.test(s) ? s.toLowerCase().replace(/(^|[\s&'-])([a-z])/g, (_, a, b) => a + b.toUpperCase()) : s);

const CATEGORY: [ExpenseCategory, RegExp][] = [
  ["SALARY", /(salary|payroll|راتب)/i],
  ["RENT", /(\brent\b|ايجار|إيجار)/i],
  ["FUEL", /(fuel|petrol|gas station|بنزين|محطة|jopetrol|jopetrol|total energies|يونيفرسال)/i],
  ["TRANSPORT", /(uber|careem(?! food)|jeeny|taxi|تكسي|اوبر|أوبر|كريم|جيني|\bbus\b|باص|مواصلات|parking|موقف)/i],
  ["FOOD", /(restaurant|مطعم|cafe|café|coffee|كافيه|قهوة|starbucks|mcdonald|kfc|burger|pizza|papa john|domino|talabat|طلبات|hungerstation|careem food|مخبز|bakery|shawarma|شاورما|hardee|subway|kitchen|grill|مشاوي|عصير|juice)/i],
  ["GROCERIES", /(carrefour|supermarket|سوبر ?ماركت|سامح|safeway|cozmo|كوزمو|hypermarket|بقالة|grocery|\bmart\b|market|ماركت|خضار|لحوم|mini ?market)/i],
  ["BILLS", /(zain|orange|umniah|زين|اورنج|أورنج|أمنية|امنية|كهرباء|مياه|electricity|water|فاتورة|\bbill\b|internet|إنترنت|انترنت|ipp|jepco|nepco|miyahuna|مياهنا|اشتراك الهاتف)/i],
  ["ENTERTAINMENT", /(netflix|spotify|shahid|cinema|سينما|playstation|steam|xbox|youtube|disney|anghami|game|لعبة|vox|grand cinemas)/i],
  ["HEALTH", /(pharmacy|صيدلية|hospital|مستشفى|clinic|عيادة|مختبر|lab\b|دكتور|doctor|dental|أسنان|اسنان|optic|نظارات)/i],
  ["EDUCATION", /(university|جامعة|school|مدرسة|course|udemy|coursera|كلية|college|رسوم دراسية|tuition|كتب|books?|مكتبة)/i],
  ["TRAVEL", /(airline|airways|royal jordanian|الملكية الأردنية|hotel|فندق|booking\.com|airbnb|flydubai|ryanair|wizz|طيران|مطار|airport)/i],
  ["SHOPPING", /(amazon|noon|aliexpress|zara|h&m|\bmall\b|مول|shein|ikea|فاشن|fashion|ملابس|clothes|shoes|أحذية|electronics|الكترونيات|إلكترونيات|jarir|extra|sephora|ebay)/i],
  ["TRANSFER", /(تحويل|transfer|cliq|كليك|حوالة|exchange|صرافة)/i],
];
export function guessCategory(text: string): ExpenseCategory {
  return CATEGORY.find(([, re]) => re.test(text))?.[0] ?? "OTHER";
}

/** The date written in the message (day first, as banks here write it), in the user's time zone; null when there is none. */
function findDate(t: string, zone: string): DateTime | null {
  const time = t.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?\b/);
  const hm = time ? { hour: Number(time[1]), minute: Number(time[2]) } : { hour: 12, minute: 0 };
  const iso = t.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) return DateTime.fromObject({ year: +iso[1], month: +iso[2], day: +iso[3], ...hm }, { zone }).isValid ? DateTime.fromObject({ year: +iso[1], month: +iso[2], day: +iso[3], ...hm }, { zone }) : null;
  const dmy = t.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/);
  if (dmy) {
    const year = dmy[3].length === 2 ? 2000 + +dmy[3] : +dmy[3];
    const d = DateTime.fromObject({ year, month: +dmy[2], day: +dmy[1], ...hm }, { zone });
    return d.isValid ? d : null;
  }
  return null;
}

export const smsFingerprint = (userId: string, text: string) => createHash("sha256").update(`${userId}\n${latinDigits(text).toLowerCase().replace(/\s+/g, " ").trim()}`).digest("hex");

export function parseBankSms(raw: string, o: { userId: string; zone: string; receivedAt?: Date }): SmsResult {
  const text = latinDigits(raw).replace(/\s+/g, " ").trim();
  if (OTP.test(text) && !/(مبلغ|amount|بقيمة|JOD|دينار)/i.test(text)) return { ok: false, reason: "otp" };
  const found = findAmount(text);
  if (!found) return { ok: false, reason: "no_amount" };

  const plain = text.replace(CREDIT_CARD, " ");
  const income = INCOME.test(plain);
  const out = OUT.test(plain);
  if (!income && !out) return { ok: false, reason: "not_transaction" };
  const kind: ExpenseKind = income && !out ? "INCOME" : out && !income ? "EXPENSE" : /(debited|debit\b|خصم|شراء|purchase|سحب|دفع)/i.test(plain) ? "EXPENSE" : "INCOME";

  let merchant: string | null = null;
  if (/(سحب|withdraw|atm|صراف)/i.test(plain)) merchant = "ATM";
  else {
    const m = MERCHANT_AFTER.exec(text);
    if (m) merchant = titleCase(m[1].replace(/\s+/g, " ").replace(/\s+\d{4,}$/, "").trim());
  }
  if (merchant && (merchant.length < 2 || /^(your|account|حسابكم|حسابك|the|my)\b/i.test(merchant))) merchant = null;

  const date = findDate(text, o.zone) ?? DateTime.fromJSDate(o.receivedAt ?? new Date(), { zone: o.zone });
  const category = kind === "INCOME" ? (/(salary|payroll|راتب)/i.test(plain) ? "SALARY" : "OTHER") : guessCategory(`${merchant ?? ""} ${plain}`);
  return { ok: true, kind, amount: found.amount, currency: found.currency, merchant, category, spentAt: date.toJSDate(), fingerprint: smsFingerprint(o.userId, raw) };
}
