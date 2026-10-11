import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { isOffensiveName } from "./assistant-name";

describe("assistant name filter", () => {
  test("clean names pass (Arabic and English)", () => {
    for (const n of ["Oplex", "سراج", "نوفا", "ليلى", "Sam", "كسوف", "Arsenal", "Peacock", "Dickens", "Assistant", "جنى", "ريم 2", "Max"]) assert.equal(isOffensiveName(n), false, n);
  });
  test("offensive names are refused, also disguised", () => {
    for (const n of ["شرموطة", "ش ر م و ط ه", "كســـس", "ابن الكلب", "fuck", "f u c k", "sh1t", "B!tch", "Hitler", "porn", "الكلب", "sex"]) assert.equal(isOffensiveName(n), true, n);
  });
});
