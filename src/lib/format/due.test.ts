import { test } from "node:test";
import assert from "node:assert/strict";
import { formatDue, formatMinutes } from "./due";

test("relative day labels", () => {
  const today = "2026-10-07"; // Wednesday
  assert.equal(formatDue({ date: "2026-10-07", time: null }, today), "اليوم");
  assert.equal(formatDue({ date: "2026-10-08", time: null }, today), "بكرا");
  assert.equal(formatDue({ date: "2026-10-06", time: null }, today), "مبارح");
  assert.match(formatDue({ date: "2026-10-11", time: null }, today), /الأحد/);
  assert.match(formatDue({ date: "2026-10-07", time: "17:00" }, today), /^اليوم 5:00/);
});

test("durations", () => {
  assert.equal(formatMinutes(35), "35 د");
  assert.equal(formatMinutes(120), "2 س");
  assert.equal(formatMinutes(90), "1 س 30 د");
});
