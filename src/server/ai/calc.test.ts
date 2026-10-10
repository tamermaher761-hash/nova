import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { calculate } from "./calc";

const r = (e: string) => {
  const x = calculate(e);
  return x.ok ? x.result : `ERR:${x.error}`;
};

describe("the calculator", () => {
  test("exact arithmetic where models slip", () => {
    assert.equal(r("12345 * 6789"), "83810205");
    assert.equal(r("(17.5 / 100) * 2480"), "434");
    assert.equal(r("2^10 - 1"), "1023");
    assert.equal(r("sqrt(144) + 3!"), "18");
  });
  test("units, percentages, statistics", () => {
    assert.equal(r("5 km to m"), "5000 m");
    assert.equal(r("mean([4, 8, 15, 16, 23, 42])"), "18");
    assert.equal(r("std([2,4,4,4,5,5,7,9], 'uncorrected')"), "2");
  });
  test("algebra: derivatives and simplification", () => {
    assert.equal(r("derivative('x^3 + 2x', 'x')"), "3 * x ^ 2 + 2");
    assert.equal(r("simplify('2x + 3x')"), "5 * x");
  });
  test("Arabic digits and symbols are understood", () => {
    assert.equal(r("٣٫٥ × ٢"), "7");
    assert.equal(r("١٠٠ ÷ ٤"), "25");
    assert.equal(r("√81"), "9");
  });
  test("nothing dangerous runs", () => {
    for (const bad of ["import({a: 1})", "createUnit('x')", "evaluate('1+1')", "parse('1+1')"]) assert.match(r(bad), /^ERR:/, bad);
    assert.match(r("x".repeat(400)), /^ERR:/);
    assert.match(r(""), /^ERR:/);
  });
  test("a bad expression is an error message, not a crash", () => {
    assert.match(r("2 +* 3"), /^ERR:/);
  });
});
