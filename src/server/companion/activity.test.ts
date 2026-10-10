import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
let act: typeof import("./activity");
let loc: typeof import("./location");
let db: typeof import("@/server/db/client").db;
let buildTools: typeof import("@/server/ai/tools").buildTools;
const realFetch = globalThis.fetch;
const TZ = "Asia/Amman";
// 12:00 local on 2026-10-08
const NOON = new Date("2026-10-08T09:00:00Z");
const at = (min: number) => new Date(NOON.getTime() + min * 60_000);

before(async () => {
  ({ db } = await import("@/server/db/client"));
  act = await import("./activity");
  loc = await import("./location");
  ({ buildTools } = await import("@/server/ai/tools"));
  globalThis.fetch = (async (url: string) => {
    const u = String(url);
    if (u.includes("routing.openstreetmap.de/routed-car")) return new Response(JSON.stringify({ routes: [{ distance: 12400, duration: 1260 }] }));
    if (u.includes("routing.openstreetmap.de/routed-foot")) return new Response(JSON.stringify({ routes: [{ distance: 11800, duration: 8500 }] }));
    if (u.includes("nominatim.openstreetmap.org/search")) return new Response(JSON.stringify([{ lat: "31.9700", lon: "35.9100", display_name: "الجامعة الأردنية, عمّان, الأردن" }]));
    if (u.includes("nominatim")) return new Response(JSON.stringify({ address: { suburb: "الجبيهة", city: "عمّان", country: "الأردن" } }));
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = realFetch;
});

let n = 0;
async function user(on = true) {
  const u = await db.user.create({ data: { name: "A", email: `act${n++}@t.com` } });
  await db.userPreference.create({ data: { userId: u.id, locationEnabled: true, activityEnabled: on, locationHistory: true } });
  return u.id;
}
const seg = (mode: "still" | "walking" | "running" | "vehicle" | "steps", from: number, to: number, o: Partial<Parameters<typeof act.saveSegments>[1][number]> = {}) => ({
  mode,
  startAt: at(from),
  endAt: at(to),
  steps: 0,
  distanceM: 0,
  maxSpeedKmh: 0,
  ...o,
});

describe("movement tracking", () => {
  test("nothing is stored while tracking is off", async () => {
    const id = await user(false);
    const r = await act.saveSegments(id, [seg("walking", -10, -5, { steps: 400, distanceM: 300 })], NOON);
    assert.equal(r.ok, false);
    assert.equal(await db.activitySegment.count({ where: { userId: id } }), 0);
  });

  test("a day adds up: steps, minutes on foot and in a car, km", async () => {
    const id = await user();
    await act.saveSegments(id, [seg("walking", -120, -100, { steps: 2000, distanceM: 1500, stepSource: "sensor" }), seg("vehicle", -90, -60, { distanceM: 14_000, maxSpeedKmh: 80 }), seg("walking", -50, -40, { steps: 900, distanceM: 700, stepSource: "sensor" })], NOON);
    const d = await act.activityForDay(id, TZ, DateTime.fromJSDate(NOON, { zone: TZ }));
    assert.equal(d.steps, 2900);
    assert.equal(d.walking_min, 30);
    assert.equal(d.vehicle_min, 30);
    assert.equal(d.vehicle_km, 14);
    assert.equal(d.distance_on_foot_km, 2.2);
    assert.equal(d.tracked_min, 60);
    assert.equal(d.step_source, "sensor");
    const other = await act.activityForDay(id, TZ, DateTime.fromJSDate(NOON, { zone: TZ }).minus({ days: 1 }));
    assert.equal(other.steps, 0, "yesterday has nothing");
  });

  test("the same stretch arriving in pieces is one row; users are isolated", async () => {
    const a = await user();
    const b = await user();
    await act.saveSegments(a, [seg("walking", -30, -25, { steps: 500, distanceM: 350 })], NOON);
    await act.saveSegments(a, [seg("walking", -24.5, -20, { steps: 450, distanceM: 330 })], NOON);
    const rows = await db.activitySegment.findMany({ where: { userId: a } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].steps, 950);
    assert.equal((await act.activityForDay(b, TZ, DateTime.fromJSDate(NOON, { zone: TZ }))).steps, 0);
  });

  test("impossible numbers are clamped; the future and the distant past are refused", async () => {
    const id = await user();
    await act.saveSegments(id, [seg("walking", -10, -5, { steps: 90_000, distanceM: 400_000 }), seg("walking", 60, 70, { steps: 100 }), seg("walking", -5000, -4990, { steps: 100 })], NOON);
    const rows = await db.activitySegment.findMany({ where: { userId: id } });
    assert.equal(rows.length, 1);
    assert.ok(rows[0].steps <= 5 * 60 * 3.5, `${rows[0].steps}`);
    assert.ok(rows[0].distanceM <= 5 * 60 * 3, `${rows[0].distanceM}`);
  });

  test("«what are they doing now» only while the phone is reporting", async () => {
    const id = await user();
    await act.saveSegments(id, [seg("vehicle", -6, -1, { distanceM: 3000, maxSpeedKmh: 70 })], NOON);
    assert.equal((await act.currentActivity(id, NOON))?.mode, "vehicle");
    assert.equal(await act.currentActivity(id, at(30)), null, "the report is 30 minutes old");
  });

  test("a drive moves the position but writes no diary visits; turning location off wipes the movement data", async () => {
    const id = await user();
    await act.saveSegments(id, [seg("vehicle", -10, -1, { distanceM: 5000, startLat: 31.9, startLon: 35.9, endLat: 31.95, endLon: 35.95 })], NOON);
    const p = await db.userPreference.findUniqueOrThrow({ where: { userId: id } });
    assert.equal(p.lastLat, 31.95);
    assert.equal(await db.locationVisit.count({ where: { userId: id } }), 0);
    await loc.setLocationEnabled(id, false);
    assert.equal(await db.activitySegment.count({ where: { userId: id } }), 0);
    assert.equal((await db.userPreference.findUniqueOrThrow({ where: { userId: id } })).activityEnabled, false);
  });
});

describe("the phone app (native step counter)", () => {
  test("a steps-only gap adds steps but no minutes; native steps count even in a drive window", async () => {
    const id = await user();
    await act.saveSegments(id, [seg("steps", -180, -60, { steps: 4200, stepSource: "native" }), seg("vehicle", -40, -20, { steps: 35, distanceM: 9000, maxSpeedKmh: 70, stepSource: "native" })], NOON);
    const d = await act.activityForDay(id, TZ, DateTime.fromJSDate(NOON, { zone: TZ }));
    assert.equal(d.steps, 4235);
    assert.equal(d.tracked_min, 20, "only the drive was observed");
    assert.equal(d.vehicle_min, 20);
    assert.equal(d.step_source, "sensor");
    assert.equal((await act.currentActivity(id, at(-19)))?.mode, "vehicle", "a steps-only gap never says what they are doing");
  });
  test("web-sensor steps in a drive are still ignored (car vibration), only the phone's own counter is trusted", async () => {
    const id = await user();
    await act.saveSegments(id, [seg("vehicle", -40, -20, { steps: 500, distanceM: 9000, maxSpeedKmh: 70, stepSource: "sensor" })], NOON);
    assert.equal((await act.activityForDay(id, TZ, DateTime.fromJSDate(NOON, { zone: TZ }))).steps, 0);
  });
});

describe("the agent's movement and route tools", () => {
  const run = async (id: string, name: "get_activity" | "route_to", input: object) => {
    const ctx = { userId: id, timezone: TZ, actor: "USER" as const, now: NOON, name: "A" };
    const tools = buildTools(ctx, { conversationId: "c", confirmationMode: "SMART", autoMemory: true });
    return (await (tools[name] as unknown as { execute: (i: object, o: object) => Promise<Record<string, unknown>> }).execute(input, { toolCallId: "t", messages: [] })) as Record<string, unknown>;
  };

  test("get_activity: honest numbers with the tracked time, trips, and what they do now", async () => {
    const id = await user();
    await act.saveSegments(id, [seg("walking", -40, -20, { steps: 2400, distanceM: 1700, stepSource: "sensor" }), seg("vehicle", -6, -1, { distanceM: 4000, maxSpeedKmh: 60 })], NOON);
    const r = (await run(id, "get_activity", {})) as { now: { doing: string }; days: { steps: number; tracked_min: number }[]; trips: unknown[]; instruction: string };
    assert.equal(r.now.doing, "vehicle");
    assert.equal(r.days[0].steps, 2400);
    assert.equal(r.days[0].tracked_min, 25);
    assert.ok(r.trips.length >= 1);
    assert.match(r.instruction, /tracked_min/);
  });

  test("get_activity says so when tracking is off", async () => {
    const id = await user(false);
    assert.equal(((await run(id, "get_activity", {})) as { error: string }).error, "tracking_off");
  });

  test("route_to: car and foot times for a saved place or a named place", async () => {
    const id = await user();
    await db.userPreference.update({ where: { userId: id }, data: { lastLat: 31.9, lastLon: 35.9, lastPlace: "الجبيهة", locationAt: NOON } });
    await db.savedPlace.create({ data: { userId: id, name: "الجامعة", lat: 31.97, lon: 35.91 } });
    const saved = (await run(id, "route_to", { to: "الجامعة" })) as { to: string; by_car: { km: number; minutes: number }; on_foot: { minutes: number }; maps_link: string };
    assert.equal(saved.to, "الجامعة");
    assert.deepEqual(saved.by_car, { km: 12.4, minutes: 21 });
    assert.equal(saved.on_foot.minutes, 142);
    assert.match(saved.maps_link, /google\.com\/maps\/dir/);
    const free = (await run(id, "route_to", { to: "مول الاسكندرية" })) as { to: string; by_car: unknown };
    assert.match(free.to, /الجامعة الأردنية/);
    assert.ok(free.by_car);
  });

  test("route_to without a position asks for location instead of guessing", async () => {
    const id = await user();
    assert.equal(((await run(id, "route_to", { to: "الجامعة" })) as { error: string }).error, "no_location");
  });
});
