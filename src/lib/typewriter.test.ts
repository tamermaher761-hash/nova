import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { nextCount, safeCut } from "./typewriter";

describe("typing animation", () => {
  test("reveals whole words", () => {
    assert.equal(safeCut("hello wonderful world", 8), "hello wonderful");
    assert.equal(safeCut("مرحبا بك يا ماهر", 3), "مرحبا");
    assert.equal(safeCut("abc", 99), "abc");
  });

  test("a formula appears whole, never half-drawn", () => {
    const t = "نحسب \\(x^2 + 1 = 5\\) ثم نكمل";
    const mid = t.indexOf("x^2") + 1;
    assert.equal(safeCut(t, mid), "نحسب \\(x^2 + 1 = 5\\)");
    const display = "قبل \\[ a = b \\] بعد";
    assert.equal(safeCut(display, display.indexOf("a =")), "قبل \\[ a = b \\]");
  });

  test("a formula still being streamed is held back until its closing delimiter arrives", () => {
    const partial = "نحسب \\(x^2 + 1";
    assert.equal(safeCut(partial, partial.length - 1), "نحسب ");
    assert.equal(safeCut("a $$ b", 4), "a ");
  });

  test("speeds up when text piles up, and always finishes", () => {
    assert.equal(nextCount(0, 10), 3);
    assert.ok(nextCount(0, 1600) >= 100);
    let n = 0;
    for (let i = 0; i < 1000 && n < 500; i++) n = nextCount(n, 500);
    assert.equal(n, 500);
  });
});
