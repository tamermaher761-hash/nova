import "server-only";
import { db } from "@/server/db/client";

/**
 * Location is opt-in. We keep ONLY the latest position (no history), and
 * turning it off wipes it. Reverse geocoding + weather use free, keyless APIs.
 */
const UA = { "User-Agent": "Oplex personal assistant (self-hosted)" };
const fetchJson = async <T>(url: string, ms = 4000): Promise<T | null> => {
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms), cache: "no-store" });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
};

export async function reverseGeocode(lat: number, lon: number): Promise<string | null> {
  const r = await fetchJson<{ address?: Record<string, string> }>(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&addressdetails=1&accept-language=ar&lat=${lat}&lon=${lon}`,
  );
  const a = r?.address;
  if (!a) return null;
  const street = a.road ?? a.pedestrian ?? a.footway;
  const area = a.suburb ?? a.neighbourhood ?? a.quarter ?? a.village ?? a.town;
  const city = a.city ?? a.town ?? a.state;
  return [street, area !== city ? area : null, city, a.country].filter(Boolean).join("، ") || null;
}

/** Great-circle distance in metres. */
export function distanceM(aLat: number, aLon: number, bLat: number, bLon: number) {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const SAME_PLACE_M = 150; // closer than this = still at the same place
const VISIT_GAP_MS = 6 * 60 * 60_000; // same spot after up to 6h without signal = the same visit
const KEEP_DAYS = 60; // diary retention

/** The user's named place that contains this point, if any. */
export async function matchSavedPlace(userId: string, lat: number, lon: number) {
  const places = await db.savedPlace.findMany({ where: { userId } });
  let best: (typeof places)[number] | null = null;
  let bestD = Infinity;
  for (const p of places) {
    const d = distanceM(lat, lon, p.lat, p.lon);
    if (d <= p.radiusM && d < bestD) [best, bestD] = [p, d];
  }
  return best;
}

/**
 * The saved place's name is shown in front of the street name: «بيتي (شارع الرئاسة…)». When the user hasn't moved, the previous label is
 * reused as the street name — so the wrapper must come off first, or every save adds another «بيتي (…)» around it.
 */
export function plainArea(label: string | null, names: string[]): string | null {
  let s = label?.trim() ?? "";
  for (let i = 0; i < 200 && s; i++) {
    const n = names.find((x) => s.startsWith(`${x} (`) && s.endsWith(")"));
    if (!n) break;
    s = s.slice(n.length + 2, -1).trim();
  }
  return s || null;
}

/** A fix worse than this (Wi-Fi/IP guesses can be kilometres off) must never become a "place". */
export const MAX_ACCURACY_M = 200;
/** A stop shorter than this is GPS noise or just passing by — not a visit worth telling the user about. */
export const MIN_VISIT_MS = 10 * 60_000;

/** `moving`: the position is kept fresh but no diary visit is written (a drive would otherwise become dozens of tiny stops). */
export async function saveLocation(userId: string, lat: number, lon: number, now = new Date(), accuracyM?: number, opts: { moving?: boolean } = {}) {
  if (accuracyM != null && accuracyM > MAX_ACCURACY_M) return { ok: false as const, reason: "inaccurate" };
  const prev = await db.userPreference.findUnique({ where: { userId }, select: { lastLat: true, lastLon: true, lastPlace: true, locationEnabled: true, locationHistory: true } });
  if (!prev?.locationEnabled) return { ok: false as const, reason: "disabled" };
  const named = await matchSavedPlace(userId, lat, lon);
  // Only re-geocode when the user actually moved (~150 m) — street-level names need a fresher lookup than a suburb did.
  const moved = prev.lastLat == null || distanceM(prev.lastLat, prev.lastLon ?? 0, lat, lon) > 150;
  const names = (await db.savedPlace.findMany({ where: { userId }, select: { name: true } })).map((x) => x.name);
  const before = plainArea(prev.lastPlace, names);
  const area = moved ? ((await reverseGeocode(lat, lon)) ?? before) : before;
  const place = named ? `${named.name}${area ? ` (${area})` : ""}` : area;
  await db.userPreference.update({ where: { userId }, data: { lastLat: lat, lastLon: lon, lastPlace: place, locationAt: now } });

  if (prev.locationHistory && !opts.moving) {
    const last = await db.locationVisit.findFirst({ where: { userId }, orderBy: { arrivedAt: "desc" } });
    const stillThere = last && distanceM(last.lat, last.lon, lat, lon) <= SAME_PLACE_M && now.getTime() - last.lastSeenAt.getTime() < VISIT_GAP_MS;
    if (stillThere) await db.locationVisit.update({ where: { id: last.id }, data: { lastSeenAt: now } });
    else {
      await db.locationVisit.create({ data: { userId, lat, lon, place: area, placeId: named?.id ?? null, arrivedAt: now, lastSeenAt: now } });
      await db.locationVisit.deleteMany({ where: { userId, arrivedAt: { lt: new Date(now.getTime() - KEEP_DAYS * 86_400_000) } } });
    }
  }
  return { ok: true as const, place };
}

/** "هاد بيتي" → name the place the user is at right now (and past visits near it). */
export async function savePlaceHere(userId: string, name: string) {
  const p = await db.userPreference.findUnique({ where: { userId }, select: { lastLat: true, lastLon: true, locationAt: true, locationEnabled: true } });
  if (!p?.locationEnabled || p.lastLat == null || p.lastLon == null) return { ok: false as const, reason: "no_location" };
  if (!p.locationAt || Date.now() - p.locationAt.getTime() > 30 * 60_000) return { ok: false as const, reason: "stale_location" };
  const clean = name.trim().slice(0, 60);
  const existing = await db.savedPlace.findFirst({ where: { userId, name: clean } });
  const place = existing
    ? await db.savedPlace.update({ where: { id: existing.id }, data: { lat: p.lastLat, lon: p.lastLon } })
    : await db.savedPlace.create({ data: { userId, name: clean, lat: p.lastLat, lon: p.lastLon } });
  // Re-label visits that happened there.
  const visits = await db.locationVisit.findMany({ where: { userId }, select: { id: true, lat: true, lon: true } });
  const near = visits.filter((v) => distanceM(v.lat, v.lon, place.lat, place.lon) <= place.radiusM).map((v) => v.id);
  if (near.length) await db.locationVisit.updateMany({ where: { id: { in: near } }, data: { placeId: place.id } });
  return { ok: true as const, name: place.name };
}

export async function deletePlace(userId: string, name: string) {
  const r = await db.savedPlace.deleteMany({ where: { userId, name: name.trim() } });
  return { ok: r.count > 0 };
}

export async function listPlaces(userId: string) {
  return db.savedPlace.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } });
}

/** The places diary for one local day (or a range), oldest first. */
export async function visitsBetween(userId: string, from: Date, to: Date) {
  const rows = await db.locationVisit.findMany({
    where: { userId, arrivedAt: { lt: to }, lastSeenAt: { gte: from } },
    orderBy: { arrivedAt: "asc" },
    include: { savedPlace: { select: { name: true } } },
    take: 100,
  });
  return rows.map((v) => ({ name: v.savedPlace?.name ?? null, area: v.place, arrivedAt: v.arrivedAt, lastSeenAt: v.lastSeenAt }));
}

export async function setLocationHistory(userId: string, enabled: boolean) {
  await db.userPreference.update({ where: { userId }, data: { locationHistory: enabled } });
  if (!enabled) await db.locationVisit.deleteMany({ where: { userId } });
}

export async function clearLocationHistory(userId: string) {
  await db.locationVisit.deleteMany({ where: { userId } });
}

export async function setLocationEnabled(userId: string, enabled: boolean) {
  await db.userPreference.update({
    where: { userId },
    data: enabled ? { locationEnabled: true } : { locationEnabled: false, locationHistory: false, activityEnabled: false, lastLat: null, lastLon: null, lastPlace: null, locationAt: null },
  });
  if (!enabled) {
    await db.locationVisit.deleteMany({ where: { userId } });
    await db.activitySegment.deleteMany({ where: { userId } }); // movement tracking needs the position
  }
}

const WMO: Record<number, string> = {
  0: "صحو", 1: "صحو غالباً", 2: "غيوم جزئية", 3: "غائم", 45: "ضباب", 48: "ضباب",
  51: "رذاذ خفيف", 53: "رذاذ", 55: "رذاذ كثيف", 61: "مطر خفيف", 63: "مطر", 65: "مطر غزير",
  66: "مطر متجمد", 67: "مطر متجمد", 71: "ثلج خفيف", 73: "ثلج", 75: "ثلج كثيف", 77: "حبيبات ثلج",
  80: "زخات مطر", 81: "زخات مطر", 82: "زخات غزيرة", 85: "زخات ثلج", 86: "زخات ثلج", 95: "عاصفة رعدية", 96: "عاصفة مع برد", 99: "عاصفة مع برد",
};

export async function geocodeCity(name: string) {
  const r = await fetchJson<{ results?: { latitude: number; longitude: number; name: string; country?: string }[] }>(
    `https://geocoding-api.open-meteo.com/v1/search?count=1&language=ar&name=${encodeURIComponent(name)}`,
  );
  const g = r?.results?.[0];
  return g ? { lat: g.latitude, lon: g.longitude, place: [g.name, g.country].filter(Boolean).join("، ") } : null;
}

/** Current conditions + the next 3 days. */
export async function getWeather(lat: number, lon: number) {
  type R = {
    current?: { temperature_2m: number; apparent_temperature: number; relative_humidity_2m: number; wind_speed_10m: number; weather_code: number };
    daily?: { time: string[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[]; weather_code: number[] };
  };
  const r = await fetchJson<R>(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=3` +
      `&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code` +
      `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code`,
  );
  if (!r?.current || !r.daily) return null;
  return {
    now: {
      temp_c: Math.round(r.current.temperature_2m),
      feels_like_c: Math.round(r.current.apparent_temperature),
      humidity: r.current.relative_humidity_2m,
      wind_kmh: Math.round(r.current.wind_speed_10m),
      sky: WMO[r.current.weather_code] ?? "—",
    },
    days: r.daily.time.map((d, i) => ({
      date: d,
      min_c: Math.round(r.daily!.temperature_2m_min[i]),
      max_c: Math.round(r.daily!.temperature_2m_max[i]),
      rain_chance: r.daily!.precipitation_probability_max[i],
      sky: WMO[r.daily!.weather_code[i]] ?? "—",
    })),
  };
}

/** Free-text place → coordinates (a shop, a university, a street), biased toward where the user is. */
export async function geocodePlace(query: string, near?: { lat: number; lon: number }) {
  const bias = near ? `&viewbox=${near.lon - 0.6},${near.lat + 0.6},${near.lon + 0.6},${near.lat - 0.6}` : "";
  const r = await fetchJson<{ lat: string; lon: string; display_name: string }[]>(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=ar&q=${encodeURIComponent(query)}${bias}`,
    6000,
  );
  const g = r?.[0];
  return g ? { lat: Number(g.lat), lon: Number(g.lon), name: g.display_name.split(",").slice(0, 2).join("،").trim() } : null;
}

export type Route = { km: number; minutes: number };
/** Real road / footpath distance and time (OpenStreetMap routing). null when the service doesn't answer. */
export async function routeBetween(from: { lat: number; lon: number }, to: { lat: number; lon: number }, profile: "car" | "foot"): Promise<Route | null> {
  const r = await fetchJson<{ routes?: { distance: number; duration: number }[] }>(
    `https://routing.openstreetmap.de/routed-${profile}/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=false`,
    7000,
  );
  const x = r?.routes?.[0];
  return x ? { km: Math.round(x.distance / 100) / 10, minutes: Math.max(1, Math.round(x.duration / 60)) } : null;
}
