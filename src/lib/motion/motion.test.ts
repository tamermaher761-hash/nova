import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { classifyMotion, estimateSteps } from "./classify";
import { StepDetector } from "./step-detector";
import { GAP_MS, counterDelta } from "./native-steps";
import { SegmentBuilder, type Window } from "./segments";

describe("classifyMotion", () => {
  test("still / walking / running / vehicle from speed and cadence", () => {
    assert.equal(classifyMotion(0.1, 0), "still");
    assert.equal(classifyMotion(1.3, 1.8), "walking");
    assert.equal(classifyMotion(1.2, 0), "walking");
    assert.equal(classifyMotion(0.2, 1.5), "walking", "steps but the GPS hasn't moved yet");
    assert.equal(classifyMotion(3.0, 2.6), "running");
    assert.equal(classifyMotion(13, 0), "vehicle");
    assert.equal(classifyMotion(4.5, 0.2), "vehicle", "traffic / a bus");
    assert.equal(classifyMotion(14, 2.4), "vehicle", "a phone shaking in a car never makes a runner at 50 km/h");
  });
  test("steps are only estimated from distance when walking or running", () => {
    assert.equal(estimateSteps("walking", 740), 1000);
    assert.equal(estimateSteps("vehicle", 5000), 0);
    assert.equal(estimateSteps("still", 10), 0);
  });
});

/** A phone in a hand/pocket while walking at `hz` steps/s: gravity + a bounce. 50 Hz sampling. */
const walk = (hz: number, seconds: number, amp = 3.2, d = new StepDetector()) => {
  for (let i = 0; i < seconds * 50; i++) {
    const t = (i / 50) * 1000;
    d.feed(0.4, 0.3, 9.81 + amp * Math.sin(2 * Math.PI * hz * (i / 50)), t);
  }
  return d;
};

describe("StepDetector", () => {
  test("counts a 10 s walk at 2 steps/s about right", () => {
    const n = walk(2, 10).steps;
    assert.ok(n >= 17 && n <= 22, `${n}`);
  });
  test("a slow walk (1.5/s) and a run (2.8/s)", () => {
    const slow = walk(1.5, 20).steps;
    assert.ok(slow >= 27 && slow <= 33, `${slow}`);
    const run = walk(2.8, 10, 6).steps;
    assert.ok(run >= 24 && run <= 30, `${run}`);
  });
  test("a still phone and car vibration count nothing", () => {
    assert.equal(walk(0, 10, 0).steps, 0);
    assert.equal(walk(18, 10, 0.4).steps, 0, "engine vibration is too fast and too small");
  });
  test("random single shakes don't add up", () => {
    const d = new StepDetector();
    d.feed(0, 0, 9.81, 0);
    d.feed(0, 0, 14, 20);
    d.feed(0, 0, 9.81, 60);
    for (let i = 0; i < 200; i++) d.feed(0, 0, 9.81, 100 + i * 20);
    assert.ok(d.steps <= 1, `${d.steps}`);
  });
});

const win = (i: number, mode: Window["mode"], steps = 0, distanceM = 0): Window => ({ t0: i * 15_000, t1: (i + 1) * 15_000, mode, steps, distanceM, maxSpeedKmh: 5, stepSource: steps ? "sensor" : null, end: { lat: 31 + i * 0.001, lon: 35 } });

describe("SegmentBuilder", () => {
  test("same mode joins into one segment; totals add up", () => {
    const b = new SegmentBuilder();
    for (let i = 0; i < 4; i++) assert.deepEqual(b.add(win(i, "walking", 30, 20)), []);
    const [s] = b.flush();
    assert.equal(s.mode, "walking");
    assert.equal(s.steps, 120);
    assert.equal(s.distanceM, 80);
    assert.equal(s.endAt - s.startAt, 60_000);
  });
  test("one odd window doesn't split a drive; two do", () => {
    const b = new SegmentBuilder();
    b.add(win(0, "vehicle", 0, 200));
    b.add(win(1, "still"));
    assert.deepEqual(b.add(win(2, "vehicle", 0, 200)), [], "a red light");
    const out = [...b.add(win(3, "walking", 20, 15)), ...b.add(win(4, "walking", 20, 15))];
    assert.equal(out.length, 1);
    assert.equal(out[0].mode, "vehicle");
    assert.equal(out[0].distanceM, 400);
    const rest = b.flush();
    assert.equal(rest[0].mode, "walking");
    assert.equal(rest[0].steps, 40);
  });
  test("a very long stretch is sent in pieces", () => {
    const b = new SegmentBuilder();
    let sent = 0;
    for (let i = 0; i < 40; i++) sent += b.add(win(i, "walking", 25, 18)).length;
    assert.ok(sent >= 1);
  });
});

describe("the phone's own step counter", () => {
  test("steps between two readings = the difference, also across hours the app was closed", () => {
    assert.equal(counterDelta(10_000, 10_850), 850);
    assert.equal(counterDelta(10_000, 10_000), 0);
  });
  test("the first reading has nothing to compare with; a reboot starts the counter again", () => {
    assert.equal(counterDelta(null, 5000), 0);
    assert.equal(counterDelta(48_000, 320), 320, "after a reboot everything shown is new");
    assert.equal(counterDelta(100, Number.NaN), 0);
  });
  test("a gap is anything longer than a window or two without the app", () => {
    assert.ok(GAP_MS > 15_000);
  });
});
