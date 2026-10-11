import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { parseBankSms, smsFingerprint, latinDigits, guessCategory, type ParsedSms } from "./sms";

const o = { userId: "u1", zone: "Asia/Amman", receivedAt: new Date("2026-10-11T09:00:00Z") };
function ok(text: string): ParsedSms {
  const r = parseBankSms(text, o);
  assert.ok(r.ok, `parsed: ${text} → ${JSON.stringify(r)}`);
  return r as ParsedSms;
}
const day = (d: Date) => DateTime.fromJSDate(d, { zone: o.zone }).toFormat("yyyy-MM-dd");

describe("bank text messages", () => {
  test("an English purchase: amount, place (neatly cased), category, the date written in it; the balance is not the amount", () => {
    const r = ok("Purchase of JOD 12.500 at CARREFOUR AMMAN on card ending 1234 on 12/10/2026. Avl bal JOD 1,250.000");
    assert.deepEqual([r.kind, r.amount, r.currency, r.merchant, r.category, day(r.spentAt)], ["EXPENSE", 12.5, "JOD", "Carrefour Amman", "GROCERIES", "2026-10-12"]);
  });
  test("an Arabic purchase with the date in ISO form", () => {
    const r = ok("تمت عملية شراء بقيمة 8.250 دينار لدى مطعم هاشم بتاريخ 2026-10-09");
    assert.deepEqual([r.kind, r.amount, r.merchant, r.category, day(r.spentAt)], ["EXPENSE", 8.25, "مطعم هاشم", "FOOD", "2026-10-09"]);
  });
  test("Arabic-Indic digits and a cash withdrawal", () => {
    const r = ok("تم سحب مبلغ ٥٠٫٠٠٠ دينار من الصراف الآلي");
    assert.deepEqual([r.kind, r.amount, r.merchant], ["EXPENSE", 50, "ATM"]);
    assert.equal(latinDigits("١٢٫٥٠٠"), "12.500");
  });
  test("money coming in: a salary is income and says so", () => {
    const r = ok("تم إيداع مبلغ 500.000 دينار في حسابكم. راتب شهر 10");
    assert.deepEqual([r.kind, r.amount, r.category], ["INCOME", 500, "SALARY"]);
  });
  test("a credit-card purchase in dollars is an expense (the word «credit» does not make it income)", () => {
    const r = ok("Credit card purchase USD 19.99 at NETFLIX.COM");
    assert.deepEqual([r.kind, r.amount, r.currency, r.category], ["EXPENSE", 19.99, "USD", "ENTERTAINMENT"]);
  });
  test("a transfer to a person, and a bill", () => {
    const t = ok("تم تحويل 25 دينار إلى أحمد عبر كليك");
    assert.deepEqual([t.kind, t.amount, t.category], ["EXPENSE", 25, "TRANSFER"]);
    assert.match(t.merchant ?? "", /^أحمد/);
    const b = ok("تم دفع فاتورة زين بمبلغ 15.000 دينار");
    assert.deepEqual([b.kind, b.amount, b.category], ["EXPENSE", 15, "BILLS"]);
  });
  test("thousands separators", () => {
    assert.equal(ok("Purchase of JOD 1,250.500 at IKEA").amount, 1250.5);
  });
  test("things that are not transactions are left alone: codes, offers, balances", () => {
    for (const [text, reason] of [
      ["رمز التحقق الخاص بك هو 483920. لا تشاركه مع أحد", "otp"],
      ["Your OTP is 123456", "otp"],
      ["عرض خاص! احصل على خصم 20% على بطاقتك", "no_amount"],
      ["Your balance is JOD 1,250.000", "no_amount"],
      ["مرحبا، رصيدك الحالي 300.000 دينار. شكرا لاختيارك البنك", "no_amount"],
    ] as const) {
      const r = parseBankSms(text, o);
      assert.equal(r.ok, false, text);
      assert.equal((r as { reason: string }).reason, reason, text);
    }
  });
  test("no date in the message → the time it arrived; and the same message is recognised, only for the same person", () => {
    const text = "Purchase of JOD 3.000 at Starbucks";
    assert.equal(day(ok(text).spentAt), "2026-10-11");
    assert.equal(smsFingerprint("u1", text), smsFingerprint("u1", `  ${text.toUpperCase()}  `));
    assert.notEqual(smsFingerprint("u1", text), smsFingerprint("u2", text));
  });
  test("category guesses", () => {
    assert.equal(guessCategory("Careem ride"), "TRANSPORT");
    assert.equal(guessCategory("Careem Food order"), "FOOD");
    assert.equal(guessCategory("صيدلية الشفاء"), "HEALTH");
    assert.equal(guessCategory("unknown shop"), "OTHER");
  });
});
