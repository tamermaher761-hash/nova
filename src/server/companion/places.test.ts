import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
let places: typeof import("./places");
let db: typeof import("@/server/db/client").db;
const realFetch = globalThis.fetch;
const calls: { url: string; body?: string }[] = [];
let handler: (url: string, body?: string) => unknown = () => ({});

before(async () => {
  places = await import("./places");
  ({ db } = await import("@/server/db/client"));
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const body = typeof init?.body === "string" ? init.body : undefined;
    calls.push({ url: String(url), body });
    const out = handler(String(url), body);
    return out === null ? new Response("", { status: 500 }) : new Response(JSON.stringify(out), { status: 200 });
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = realFetch;
});

// Amman, Jabal Amman
const LAT = 31.9539;
const LON = 35.9106;
const near = (dLat: number) => ({ lat: LAT + dLat, lon: LON });

describe("find nearby places", () => {
  test("maps Arabic words to OSM tags", () => {
    assert.deepEqual(places.osmTagsFor("أقرب صيدلية"), ["amenity=pharmacy"]);
    assert.ok(places.osmTagsFor("سوبرماركت")!.includes("shop=supermarket"));
    assert.deepEqual(places.osmTagsFor("محل"), ["shop"]);
    assert.equal(places.osmTagsFor("شي غريب كثير"), null);
  });

  test("nearest first, with distance, address and a Google Maps link — no key needed", async () => {
    calls.length = 0;
    handler = () => ({
      elements: [
        { type: "node", ...near(0.009), tags: { name: "صيدلية البعيدة", "addr:street": "شارع الجامعة", opening_hours: "Mo-Su 08:00-23:00" } }, // ≈ 1 km
        { type: "node", ...near(0.002), tags: { name: "صيدلية القريبة", phone: "+962 6 000 0000" } }, // ≈ 220 m
        { type: "node", ...near(0.001), tags: { amenity: "pharmacy" } }, // no name → dropped
      ],
    });
    const r = await places.findNearby({ query: "أقرب صيدلية", lat: LAT, lon: LON });
    assert.equal(r?.source, "osm");
    assert.deepEqual(r!.results.map((p) => p.name), ["صيدلية القريبة", "صيدلية البعيدة"]);
    assert.ok(r!.results[0].distance_m >= 200 && r!.results[0].distance_m <= 240, `${r!.results[0].distance_m}`);
    assert.match(r!.results[0].maps_url, /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=31\.9\d+,35\.9\d+/);
    assert.equal(r!.results[1].address, "شارع الجامعة");
    assert.equal(r!.results[1].hours, "Mo-Su 08:00-23:00");
    assert.match(r!.more_on_maps, /^https:\/\/www\.google\.com\/maps\/search\//);
    assert.match(decodeURIComponent(calls[0].body!), /amenity"="pharmacy"/);
  });

  test("widens the radius only when nothing is close; an honest empty list otherwise", async () => {
    calls.length = 0;
    handler = () => ({ elements: [] });
    const r = await places.findNearby({ query: "صيدلية", lat: LAT, lon: LON });
    assert.deepEqual(r?.results, []);
    assert.equal(calls.length, 3, "3 km → 8 km → 20 km");
  });

  test("a maps service that is down returns null (the tool says so instead of guessing)", async () => {
    handler = () => null;
    assert.equal(await places.findNearby({ query: "صيدلية", lat: LAT, lon: LON }), null);
  });

  test("with a Google key: Google's data (rating, open now), sorted by distance", async () => {
    calls.length = 0;
    handler = (url) =>
      url.includes("places.googleapis.com")
        ? {
            places: [
              { displayName: { text: "سوبرماركت سفيان" }, formattedAddress: "عمان", location: { latitude: LAT + 0.004, longitude: LON }, rating: 4.4, userRatingCount: 310, currentOpeningHours: { openNow: true }, googleMapsUri: "https://maps.google.com/?cid=1" },
              { displayName: { text: "ميني ماركت الحي" }, location: { latitude: LAT + 0.001, longitude: LON }, currentOpeningHours: { openNow: false } },
            ],
          }
        : {};
    const r = await places.findNearby({ query: "سوبرماركت", lat: LAT, lon: LON, googleKey: "test-key" });
    assert.equal(r?.source, "google");
    assert.deepEqual(r!.results.map((p) => p.name), ["ميني ماركت الحي", "سوبرماركت سفيان"]);
    assert.equal(r!.results[1].rating, 4.4);
    assert.equal(r!.results[1].open_now, true);
    assert.equal(r!.results[1].maps_url, "https://maps.google.com/?cid=1");
    assert.equal(calls.length, 1);
  });

  test("the tool uses the GPS position — and never asks for an address when it has one", async () => {
    const { buildTools } = await import("@/server/ai/tools");
    const u = await db.user.create({ data: { name: "L", email: "near@t.com" } });
    await db.userPreference.create({ data: { userId: u.id, locationEnabled: false } });
    const tools = buildTools({ userId: u.id, timezone: "Asia/Amman", actor: "AI", now: new Date() }, { conversationId: "x", confirmationMode: "SMART" });
    const run = (q: object) => (tools.find_nearby.execute as unknown as (i: object, o: object) => Promise<Record<string, unknown>>)(q, { toolCallId: "n", messages: [] });

    const off = await run({ query: "صيدلية" });
    assert.equal(off.error, "no_location");
    assert.match(String(off.hint), /Settings/);

    await db.userPreference.update({ where: { userId: u.id }, data: { locationEnabled: true, lastLat: LAT, lastLon: LON, lastPlace: "جبل عمان، عمّان", locationAt: new Date() } });
    handler = () => ({ elements: [{ type: "node", ...near(0.003), tags: { name: "صيدلية الأمل" } }] });
    const on = (await run({ query: "صيدلية" })) as { from: string; results: { name: string }[] };
    assert.equal(on.from, "جبل عمان، عمّان");
    assert.equal(on.results[0].name, "صيدلية الأمل");
  });
});
