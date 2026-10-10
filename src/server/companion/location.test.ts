import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
let loc: typeof import("./location");
let db: typeof import("@/server/db/client").db;
const realFetch = globalThis.fetch;
const calls: string[] = [];

before(async () => {
  ({ db } = await import("@/server/db/client"));
  loc = await import("./location");
  globalThis.fetch = (async (url: string) => {
    calls.push(String(url));
    const body = String(url).includes("nominatim")
      ? { address: { suburb: "الشميساني", city: "عمّان", country: "الأردن" } }
      : {
          current: { temperature_2m: 24.4, apparent_temperature: 23.6, relative_humidity_2m: 40, wind_speed_10m: 12.2, weather_code: 1 },
          daily: { time: ["2026-10-08", "2026-10-09", "2026-10-10"], temperature_2m_max: [26, 25, 22], temperature_2m_min: [14, 13, 12], precipitation_probability_max: [0, 10, 60], weather_code: [1, 2, 61] },
        };
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = realFetch;
});

describe("location & weather", () => {
  test("weather is parsed into Arabic, rounded numbers", async () => {
    const w = await loc.getWeather(31.95, 35.91);
    assert.deepEqual(w?.now, { temp_c: 24, feels_like_c: 24, humidity: 40, wind_kmh: 12, sky: "صحو غالباً" });
    assert.equal(w?.days[2].sky, "مطر خفيف");
    assert.equal(w?.days[2].rain_chance, 60);
  });

  test("location is stored only when enabled; turning it off wipes it", async () => {
    const u = await db.user.create({ data: { name: "L", email: "loc@t.com" } });
    await db.userPreference.create({ data: { userId: u.id } });
    assert.equal((await loc.saveLocation(u.id, 31.95, 35.91)).ok, false, "off by default");

    await loc.setLocationEnabled(u.id, true);
    const r = await loc.saveLocation(u.id, 31.95, 35.91);
    assert.equal(r.ok && r.place, "الشميساني، عمّان، الأردن");

    const before = calls.length;
    await loc.saveLocation(u.id, 31.9501, 35.9101); // didn't really move → no new geocoding call
    assert.equal(calls.length, before);

    await loc.setLocationEnabled(u.id, false);
    const p = await db.userPreference.findUniqueOrThrow({ where: { userId: u.id } });
    assert.equal(p.lastLat, null);
    assert.equal(p.lastPlace, null);
  });
});

describe("places diary", () => {
  test("visits merge while you stay, split when you move; 'هون بيتي' names them; off wipes them", async () => {
    const u = await db.user.create({ data: { name: "D", email: "diary@t.com" } });
    await db.userPreference.create({ data: { userId: u.id, locationEnabled: true, locationHistory: true } });
    const at = (h: number, m = 0) => new Date(Date.UTC(2026, 9, 8, h, m));

    await loc.saveLocation(u.id, 31.9539, 35.9106, at(6)); // home
    await loc.saveLocation(u.id, 31.9540, 35.9107, at(6, 30)); // still home (~15 m)
    await loc.saveLocation(u.id, 32.0158, 35.8697, at(8)); // university (~8 km)
    await loc.saveLocation(u.id, 32.0159, 35.8698, at(11));
    await loc.saveLocation(u.id, 31.9539, 35.9106, at(14)); // home again

    let v = await loc.visitsBetween(u.id, at(0), at(23));
    assert.equal(v.length, 3);
    assert.equal(v[0].lastSeenAt.toISOString(), at(6, 30).toISOString());

    // Saying "this is my home" while at home names past and future visits there.
    await db.userPreference.update({ where: { userId: u.id }, data: { locationAt: new Date() } });
    const r = await loc.savePlaceHere(u.id, "البيت");
    assert.equal(r.ok, true);
    v = await loc.visitsBetween(u.id, at(0), at(23));
    assert.deepEqual(v.map((x) => x.name), ["البيت", null, "البيت"]);

    await loc.setLocationHistory(u.id, false);
    assert.equal((await loc.visitsBetween(u.id, at(0), at(23))).length, 0);
  });

  test("no diary is kept unless the user turned history on", async () => {
    const u = await db.user.create({ data: { name: "E", email: "nodiary@t.com" } });
    await db.userPreference.create({ data: { userId: u.id, locationEnabled: true } });
    await loc.saveLocation(u.id, 31.95, 35.91);
    assert.equal(await db.locationVisit.count({ where: { userId: u.id } }), 0);
  });
});

describe("no invented places", () => {
  test("a rough fix (Wi-Fi/IP guess) is rejected and never becomes a visit", async () => {
    const u = await db.user.create({ data: { name: "L", email: "loc-acc@t.com" } });
    await db.userPreference.create({ data: { userId: u.id, locationEnabled: true, locationHistory: true } });
    const r = await loc.saveLocation(u.id, 31.95, 35.91, new Date(), 3500);
    assert.deepEqual(r, { ok: false, reason: "inaccurate" });
    assert.equal(await db.locationVisit.count({ where: { userId: u.id } }), 0);
    assert.equal((await loc.saveLocation(u.id, 31.95, 35.91, new Date(), 20)).ok, true);
    assert.equal(await db.locationVisit.count({ where: { userId: u.id } }), 1);
  });

  test("where_was_i reports only stops of 10+ minutes and tells the model not to guess", async () => {
    const u = await db.user.create({ data: { name: "L", email: "loc-diary@t.com" } });
    await db.userPreference.create({ data: { userId: u.id, locationEnabled: true, locationHistory: true } });
    const day = new Date("2026-10-08T07:00:00Z");
    await db.locationVisit.create({ data: { userId: u.id, lat: 31.95, lon: 35.91, place: "الجبيهة", arrivedAt: day, lastSeenAt: new Date(day.getTime() + 60 * 60_000) } });
    await db.locationVisit.create({ data: { userId: u.id, lat: 31.99, lon: 35.95, place: "مكان عابر", arrivedAt: new Date(day.getTime() + 3 * 3_600_000), lastSeenAt: new Date(day.getTime() + 3 * 3_600_000) } });
    const { buildTools } = await import("@/server/ai/tools");
    const tools = buildTools({ userId: u.id, timezone: "Asia/Amman", actor: "AI", now: new Date("2026-10-08T12:00:00Z") }, { conversationId: "x", confirmationMode: "SMART" });
    const out = (await tools.where_was_i.execute!({ date: "2026-10-08" }, { toolCallId: "w", messages: [], context: {} } as never)) as { visits: { place: string }[]; ignored_short_stops?: number; instruction: string };
    assert.deepEqual(out.visits.map((v) => v.place), ["الجبيهة"]);
    assert.equal(out.ignored_short_stops, 1);
    assert.match(out.instruction, /Never add, guess or infer/);
  });
});

describe("the place label", () => {
  test("the saved place's name is wrapped around the street ONCE, however many times the position is saved", async () => {
    const u = await db.user.create({ data: { name: "W", email: "wrap@t.com" } });
    await db.userPreference.create({ data: { userId: u.id, locationEnabled: true } });
    await loc.saveLocation(u.id, 31.95, 35.91);
    await db.savedPlace.create({ data: { userId: u.id, name: "بيتي", lat: 31.95, lon: 35.91 } });
    for (let i = 0; i < 6; i++) await loc.saveLocation(u.id, 31.95, 35.91); // didn't move
    const p = await db.userPreference.findUniqueOrThrow({ where: { userId: u.id } });
    assert.equal(p.lastPlace, "بيتي (الشميساني، عمّان، الأردن)");
  });
  test("a label that is already wrapped many times is repaired", () => {
    assert.equal(loc.plainArea("بيتي (بيتي (بيتي (شارع الرئاسة، عمان)))", ["بيتي"]), "شارع الرئاسة، عمان");
    assert.equal(loc.plainArea("شارع (أ)", ["بيتي"]), "شارع (أ)");
    assert.equal(loc.plainArea(null, ["بيتي"]), null);
  });
});
