import { test } from "node:test";
import assert from "node:assert/strict";
import { PreferencesSchema, hhmmToMinutes, minutesToHhmm, preferencesFromFormData } from "./preferences";

test("HH:mm ⇄ minutes round-trips", () => {
  assert.equal(hhmmToMinutes("23:00"), 1380);
  assert.equal(minutesToHhmm(480), "08:00");
  for (const m of [0, 59, 61, 1439]) assert.equal(hhmmToMinutes(minutesToHhmm(m)), m);
});

const form = (over: Record<string, string> = {}) => {
  const f = new FormData();
  const base = {
    timezone: "Asia/Amman",
    quietHoursEnabled: "on",
    quietHoursStart: "23:00",
    quietHoursEnd: "08:00",
    dailyBriefingTime: "08:00",
    maxProactivePerDay: "8",
    confirmationMode: "SMART",
    ...over,
  };
  for (const [k, v] of Object.entries(base)) f.set(k, v);
  return f;
};

test("valid form parses into DB shape", () => {
  const r = PreferencesSchema.safeParse(preferencesFromFormData(form()));
  assert.ok(r.success);
  assert.equal(r.data.quietHoursStartMinute, 1380);
  assert.equal(r.data.dailyBriefingEnabled, false); // unchecked checkbox
  assert.equal(r.data.maxProactivePerDay, 8);
});

test("rejects bad timezone, time and limits", () => {
  const cases: Record<string, string>[] = [{ timezone: "Mars/Olympus" }, { quietHoursStart: "25:00" }, { maxProactivePerDay: "500" }, { confirmationMode: "NEVER" }];
  for (const bad of cases) {
    assert.equal(PreferencesSchema.safeParse(preferencesFromFormData(form(bad))).success, false, JSON.stringify(bad));
  }
});
