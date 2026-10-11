import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { GUEST_SYSTEM } from "./guest";
import { MAKER, MAKER_RULE } from "./identity";
import { detectStudy, withMode } from "./context-select";

describe("who made Oplex", () => {
  test("the guest prompt says Oplex and forbids naming another maker", () => {
    assert.ok(GUEST_SYSTEM.includes(MAKER));
    assert.match(MAKER_RULE, /never name any other company/i);
  });
});

describe("a mode picked with a button", () => {
  test("it forces the matching study flags without needing the words", () => {
    assert.equal(withMode(detectStudy("شو رأيك"), "live").live, true);
    assert.equal(withMode(detectStudy("شو رأيك"), "exam").exam, true);
    assert.equal(withMode(detectStudy("شو رأيك"), "deep").deep, true);
    assert.equal(withMode(detectStudy("شو رأيك")).deep, undefined, "no mode, nothing forced");
  });
});

import { detectScript, languageDirective } from "./identity";
describe("what language someone writes in", () => {
  test("Arabizi is told apart from English and Arabic", () => {
    assert.equal(detectScript("kifak ya m3allem, shu a5barak?"), "arabizi");
    assert.equal(detectScript("ana ktir ta3ban el yom habibi"), "arabizi");
    assert.equal(detectScript("hey, can you explain what a mortgage is?"), "latin");
    assert.equal(detectScript("what is the 3rd law of motion"), "latin");
    assert.equal(detectScript("مرحبا كيفك"), "arabic");
    assert.match(languageDirective("shu 3am ya3mel el 7aki")!, /Arabizi/);
    assert.match(languageDirective("how to fly")!, /NOT in Arabic/);
    assert.match(languageDirective("good morning")!, /NOT in Arabic/);
    assert.equal(languageDirective("ok"), null, "one word is too little to decide");
    assert.equal(languageDirective("مرحبا كيفك"), null);
  });
});
