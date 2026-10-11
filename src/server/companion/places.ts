import "server-only";
import { distanceM } from "./location";

/**
 * "أقرب صيدلية / محل / مطعم…" — real places around the user's GPS position, nearest first.
 *  • With GOOGLE_MAPS_API_KEY (Places API (New)): Google's own data — rating, open now, Google Maps link.
 *  • Without a key: OpenStreetMap (Overpass, then Nominatim) — free, and every result still opens in Google Maps.
 * Never invents anything: an empty list is an honest "nothing found nearby".
 */
export type Place = {
  name: string;
  distance_m: number;
  address?: string;
  rating?: number;
  ratings_count?: number;
  open_now?: boolean;
  hours?: string;
  phone?: string;
  maps_url: string;
};
export type NearbyResult = { source: "google" | "osm"; results: Place[]; more_on_maps: string };

const UA = { "User-Agent": "Oplex personal assistant (self-hosted)" };
const post = async <T>(url: string, init: RequestInit, ms = 9000): Promise<T | null> => {
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(ms), cache: "no-store" });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
};

export const directionsUrl = (lat: number, lon: number) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;
export const searchOnMapsUrl = (query: string, lat: number, lon: number) => `https://www.google.com/maps/search/${encodeURIComponent(query)}/@${lat},${lon},15z`;

/** Arabic / English words → OpenStreetMap tags. Anything not listed falls back to a free-text search. */
const CATEGORIES: [RegExp, string[]][] = [
  [/صيدلي|pharmac|دوا/i, ["amenity=pharmacy"]],
  [/سوبر ?ماركت|بقال|ميني ?ماركت|supermarket|grocery|convenience|دكان|مول/i, ["shop=supermarket", "shop=convenience", "shop=grocery", "shop=greengrocer"]],
  [/مطعم|restaurant|شاورما|فلافل|برجر|burger|بيتزا|pizza|اكل|أكل|وجبات/i, ["amenity=restaurant", "amenity=fast_food"]],
  [/كافيه|مقهى|قهوة|cafe|coffee/i, ["amenity=cafe"]],
  [/صراف|atm/i, ["amenity=atm", "amenity=bank"]],
  [/بنك|مصرف|bank/i, ["amenity=bank"]],
  [/بنزين|وقود|محطة|fuel|gas ?station|petrol/i, ["amenity=fuel"]],
  [/مستشفى|hospital|طوارئ|emergency/i, ["amenity=hospital"]],
  [/عيادة|دكتور|طبيب|clinic|doctor/i, ["amenity=clinic", "amenity=doctors"]],
  [/مخبز|فرن|bakery|خبز/i, ["shop=bakery"]],
  [/حلويات|sweets|pastry|كنافة/i, ["shop=pastry", "shop=confectionery"]],
  [/ملابس|clothes|clothing|أزياء|ازياء/i, ["shop=clothes"]],
  [/أحذية|احذية|حذاء|shoes/i, ["shop=shoes"]],
  [/موبايل|هاتف|جوال|mobile|phone|electronics|إلكترون|الكترون/i, ["shop=mobile_phone", "shop=electronics"]],
  [/مكتبة|قرطاسية|كتب|book|stationery/i, ["shop=books", "shop=stationery"]],
  [/جيم|نادي رياض|gym|fitness/i, ["leisure=fitness_centre"]],
  [/حلاق|barber|صالون|hairdresser/i, ["shop=hairdresser", "shop=barber"]],
  [/مسجد|mosque|جامع/i, ["amenity=place_of_worship"]],
  [/موقف|parking|كراج/i, ["amenity=parking"]],
  [/جامعة|university|كلية/i, ["amenity=university", "amenity=college"]],
  [/مدرسة|school/i, ["amenity=school"]],
  [/ورد|زهور|florist/i, ["shop=florist"]],
  [/ميكانيك|ورشة|تصليح سيار|car ?repair|garage/i, ["shop=car_repair"]],
  [/محل|متجر|shop|store/i, ["shop"]], // "أقرب محل" with no category → any named shop
];

export function osmTagsFor(query: string): string[] | null {
  const hit = CATEGORIES.find(([re]) => re.test(query));
  return hit ? hit[1] : null;
}

type OsmEl = { type: string; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> };

const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];

function placeFromOsm(el: OsmEl, lat: number, lon: number): Place | null {
  const t = el.tags ?? {};
  const name = t["name:ar"] ?? t.name ?? t["name:en"] ?? t.brand;
  const pLat = el.lat ?? el.center?.lat;
  const pLon = el.lon ?? el.center?.lon;
  if (!name || pLat == null || pLon == null) return null;
  const street = [t["addr:street"], t["addr:housenumber"]].filter(Boolean).join(" ");
  const address = [street, t["addr:suburb"] ?? t["addr:neighbourhood"], t["addr:city"]].filter(Boolean).join("، ");
  return {
    name,
    distance_m: Math.round(distanceM(lat, lon, pLat, pLon) / 10) * 10,
    ...(address ? { address } : {}),
    ...(t.opening_hours ? { hours: t.opening_hours } : {}),
    ...(t.phone ?? t["contact:phone"] ? { phone: (t.phone ?? t["contact:phone"]) as string } : {}),
    maps_url: directionsUrl(pLat, pLon),
  };
}

async function viaOverpass(tags: string[], lat: number, lon: number, radiusM: number): Promise<Place[] | null> {
  const parts = tags.map((tag) => {
    const [k, v] = tag.split("=");
    const filter = v ? `["${k}"="${v}"]` : `["${k}"]`;
    return `nwr${filter}["name"](around:${radiusM},${lat},${lon});`;
  });
  const body = `[out:json][timeout:12];(${parts.join("")});out center tags 60;`;
  for (const url of OVERPASS) {
    const r = await post<{ elements?: OsmEl[] }>(url, { method: "POST", headers: { ...UA, "Content-Type": "application/x-www-form-urlencoded" }, body: `data=${encodeURIComponent(body)}` });
    if (r?.elements) return r.elements.map((e) => placeFromOsm(e, lat, lon)).filter((p): p is Place => !!p);
  }
  return null;
}

async function viaNominatim(query: string, lat: number, lon: number, radiusM: number): Promise<Place[]> {
  const dLat = radiusM / 111_000;
  const dLon = radiusM / (111_000 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=10&bounded=1&addressdetails=0&accept-language=ar&q=${encodeURIComponent(query)}&viewbox=${lon - dLon},${lat + dLat},${lon + dLon},${lat - dLat}`;
  const r = await post<{ lat: string; lon: string; display_name: string; name?: string }[]>(url, { method: "GET", headers: UA });
  return (r ?? [])
    .map((x) => ({
      name: x.name || x.display_name.split("،")[0].split(",")[0],
      distance_m: Math.round(distanceM(lat, lon, Number(x.lat), Number(x.lon)) / 10) * 10,
      address: x.display_name,
      maps_url: directionsUrl(Number(x.lat), Number(x.lon)),
    }))
    .filter((p) => p.name);
}

async function viaGoogle(apiKey: string, query: string, lat: number, lon: number, radiusM: number): Promise<Place[] | null> {
  type G = {
    places?: {
      displayName?: { text?: string };
      formattedAddress?: string;
      location?: { latitude: number; longitude: number };
      rating?: number;
      userRatingCount?: number;
      currentOpeningHours?: { openNow?: boolean };
      nationalPhoneNumber?: string;
      googleMapsUri?: string;
    }[];
  };
  const r = await post<G>("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": "places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.currentOpeningHours.openNow,places.nationalPhoneNumber,places.googleMapsUri",
    },
    body: JSON.stringify({ textQuery: query, languageCode: "ar", maxResultCount: 8, rankPreference: "DISTANCE", locationBias: { circle: { center: { latitude: lat, longitude: lon }, radius: Math.min(radiusM, 50_000) } } }),
  });
  if (!r) return null;
  return (r.places ?? []).flatMap((p) => {
    if (!p.displayName?.text || !p.location) return [];
    return [
      {
        name: p.displayName.text,
        distance_m: Math.round(distanceM(lat, lon, p.location.latitude, p.location.longitude) / 10) * 10,
        ...(p.formattedAddress ? { address: p.formattedAddress } : {}),
        ...(p.rating ? { rating: p.rating, ratings_count: p.userRatingCount } : {}),
        ...(p.currentOpeningHours?.openNow !== undefined ? { open_now: p.currentOpeningHours.openNow } : {}),
        ...(p.nationalPhoneNumber ? { phone: p.nationalPhoneNumber } : {}),
        maps_url: p.googleMapsUri ?? directionsUrl(p.location.latitude, p.location.longitude),
      } satisfies Place,
    ];
  });
}

/** Nearest first; widens the search (3 km → 8 km → 20 km) only if nothing is close. */
export async function findNearby(opts: { query: string; lat: number; lon: number; radiusM?: number; googleKey?: string }): Promise<NearbyResult | null> {
  const { query, lat, lon } = opts;
  const radii = opts.radiusM ? [opts.radiusM] : [3000, 8000, 20000];
  const more = searchOnMapsUrl(query, lat, lon);
  const clean = (ps: Place[]) => [...new Map(ps.map((p) => [`${p.name}|${p.distance_m}`, p])).values()].sort((a, b) => a.distance_m - b.distance_m).slice(0, 6);

  if (opts.googleKey) {
    const g = await viaGoogle(opts.googleKey, query, lat, lon, radii[radii.length - 1]);
    if (g) return { source: "google", results: clean(g), more_on_maps: more };
  }
  const tags = osmTagsFor(query);
  let failed = true;
  for (const radius of radii) {
    const found = tags ? await viaOverpass(tags, lat, lon, radius) : await viaNominatim(query, lat, lon, radius);
    if (found === null) continue; // service unreachable → try the next radius / give up below
    failed = false;
    if (found.length) return { source: "osm", results: clean(found), more_on_maps: more };
  }
  return failed ? null : { source: "osm", results: [], more_on_maps: more };
}
