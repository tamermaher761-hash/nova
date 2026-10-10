import { test } from "node:test";
import assert from "node:assert/strict";
import { localToUtc, resolveWeekday, isInQuietHours, shiftOutOfQuietHours } from "./index";

const TZ = "Asia/Amman"; // UTC+3, no DST since 2022
// Wednesday 2026-10-07 18:00 in Amman = 15:00 UTC
const WED_EVENING = new Date("2026-10-07T15:00:00Z");

test("localToUtc converts Amman wall-clock to UTC", () => {
  const r = localToUtc("2026-10-11", "14:00", TZ);
  assert.ok(r.ok);
  assert.equal(r.utc.toISOString(), "2026-10-11T11:00:00.000Z");
});

test("localToUtc rejects malformed input", () => {
  assert.deepEqual(localToUtc("11/10/2026", "14:00", TZ), { ok: false, reason: "INVALID_DATE" });
  assert.deepEqual(localToUtc("2026-10-11", "25:00", TZ), { ok: false, reason: "INVALID_TIME" });
  assert.deepEqual(localToUtc("2026-02-30", null, TZ), { ok: false, reason: "INVALID_DATE" });
});

test("localToUtc detects DST gap (Berlin spring-forward)", () => {
  assert.deepEqual(localToUtc("2026-03-29", "02:30", "Europe/Berlin"), {
    ok: false,
    reason: "NONEXISTENT_LOCAL_TIME",
  });
});

test("'Sunday' on a Wednesday → this coming Sunday", () => {
  assert.deepEqual(resolveWeekday(7, TZ, { now: WED_EVENING }), { kind: "resolved", date: "2026-10-11" });
});

test("'Wednesday 20:00' on Wednesday 18:00 → ambiguous (today or next week)", () => {
  const r = resolveWeekday(3, TZ, { now: WED_EVENING, time: "20:00" });
  assert.equal(r.kind, "ambiguous");
});

test("'Wednesday 10:00' on Wednesday 18:00 → next week (already passed)", () => {
  assert.deepEqual(resolveWeekday(3, TZ, { now: WED_EVENING, time: "10:00" }), {
    kind: "resolved",
    date: "2026-10-14",
  });
});

test("quiet hours wrap midnight and shift to the end of the window", () => {
  const threeAmAmman = new Date("2026-10-08T00:00:00Z"); // 03:00 local
  assert.equal(isInQuietHours(threeAmAmman, TZ, 23 * 60, 8 * 60), true);
  assert.equal(shiftOutOfQuietHours(threeAmAmman, TZ, 23 * 60, 8 * 60).toISOString(), "2026-10-08T05:00:00.000Z");
  assert.equal(isInQuietHours(WED_EVENING, TZ, 23 * 60, 8 * 60), false);
});
