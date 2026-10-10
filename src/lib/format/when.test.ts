import { test } from "node:test";
import assert from "node:assert/strict";
import { formatWhen } from "./when";

test("formatWhen gives relative day, full date and 12h time", () => {
  const w = formatWhen("2026-10-08", "14:00", "2026-10-07");
  assert.equal(w.rel, "بكرا");
  assert.match(w.time ?? "", /2:00/);
  assert.equal(formatWhen("2026-10-11", null, "2026-10-07").rel, null);
  assert.equal(formatWhen("2026-10-07", null, "2026-10-07").rel, "اليوم");
});
