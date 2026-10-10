import "server-only";
import { DateTime } from "luxon";
import { db } from "@/server/db/client";
import { distanceM, matchSavedPlace, saveLocation } from "./location";

/**
 * Movement tracking (opt-in): the phone measures steps and whether the person is still / walking / running / in a vehicle, and
 * sends finished segments while the app is open. Browsers can't count steps in the background, so every number here comes with
 * how many minutes were actually tracked — the assistant must never present a partial count as the whole day.
 */
/** `steps` = a stretch where only the step count is known (the app wasn't running; the phone's own counter filled the gap). */
export type Mode = "still" | "walking" | "running" | "vehicle" | "steps";
export type SegmentInput = {
  mode: Mode;
  startAt: Date;
  endAt: Date;
  steps: number;
  distanceM: number;
  maxSpeedKmh: number;
  startLat?: number;
  startLon?: number;
  endLat?: number;
  endLon?: number;
  /** sensor = web accelerometer · native = the phone's own step counter (also counts while the app is closed) · gps = estimated from distance */
  stepSource?: "sensor" | "native" | "gps" | null;
};

const KEEP_DAYS = 60;
const JOIN_GAP_MS = 90_000; // the same mode again within this = the same stretch
const MAX_PAST_MS = 2 * 86_400_000;
const MAX_FUTURE_MS = 5 * 60_000;

export async function setActivityEnabled(userId: string, enabled: boolean) {
  await db.userPreference.upsert({ where: { userId }, update: { activityEnabled: enabled }, create: { userId, activityEnabled: enabled } });
  if (!enabled) await db.activitySegment.deleteMany({ where: { userId } });
}

/** Sanity limits: a person on foot doesn't do 40 steps/s, and nothing here may come from the future. */
function clean(s: SegmentInput, now: Date): SegmentInput | null {
  const start = s.startAt.getTime();
  const end = s.endAt.getTime();
  if (!(end > start) || end > now.getTime() + MAX_FUTURE_MS || start < now.getTime() - MAX_PAST_MS) return null;
  const minutes = (end - start) / 60_000;
  const walking = s.mode === "walking" || s.mode === "running" || s.mode === "steps" || s.stepSource === "native"; // the phone's own counter is trusted in any mode
  return {
    ...s,
    steps: walking ? Math.max(0, Math.min(Math.round(s.steps), Math.round(minutes * 60 * 3.5))) : 0,
    distanceM: Math.max(0, Math.min(Math.round(s.distanceM), Math.round(minutes * 60 * (s.mode === "vehicle" ? 70 : s.mode === "running" ? 8 : 3)))),
    maxSpeedKmh: Math.max(0, Math.min(Math.round(s.maxSpeedKmh), 250)),
  };
}

export async function saveSegments(userId: string, input: SegmentInput[], now = new Date()) {
  const prefs = await db.userPreference.findUnique({ where: { userId }, select: { activityEnabled: true, locationEnabled: true } });
  if (!prefs?.activityEnabled) return { ok: false as const, reason: "disabled" };
  let saved = 0;
  let lastEnd: SegmentInput | null = null;
  for (const raw of [...input].sort((a, b) => a.startAt.getTime() - b.startAt.getTime()).slice(0, 40)) {
    const s = clean(raw, now);
    if (!s) continue;
    const prev = await db.activitySegment.findFirst({ where: { userId }, orderBy: { endAt: "desc" } });
    const joins = prev && prev.mode === s.mode && s.startAt.getTime() - prev.endAt.getTime() <= JOIN_GAP_MS && s.startAt.getTime() >= prev.startAt.getTime();
    if (joins) {
      await db.activitySegment.update({
        where: { id: prev.id },
        data: {
          endAt: s.endAt > prev.endAt ? s.endAt : prev.endAt,
          steps: prev.steps + s.steps,
          distanceM: prev.distanceM + s.distanceM,
          maxSpeedKmh: Math.max(prev.maxSpeedKmh, s.maxSpeedKmh),
          endLat: s.endLat ?? prev.endLat,
          endLon: s.endLon ?? prev.endLon,
          stepSource: s.stepSource === "native" || prev.stepSource === "native" ? "native" : s.stepSource === "sensor" || prev.stepSource === "sensor" ? "sensor" : (s.stepSource ?? prev.stepSource),
        },
      });
    } else if (!prev || s.startAt.getTime() >= prev.startAt.getTime() - 1000) {
      await db.activitySegment.create({
        data: { userId, mode: s.mode, startAt: s.startAt, endAt: s.endAt, steps: s.steps, distanceM: s.distanceM, maxSpeedKmh: s.maxSpeedKmh, startLat: s.startLat, startLon: s.startLon, endLat: s.endLat, endLon: s.endLon, stepSource: s.stepSource ?? null },
      });
    } else continue; // older than what is stored (a retried batch)
    saved++;
    lastEnd = s;
  }
  if (saved) await db.activitySegment.deleteMany({ where: { userId, endAt: { lt: new Date(now.getTime() - KEEP_DAYS * 86_400_000) } } });
  // Keep "where am I" fresh while moving: the latest position, without writing a diary visit for every 150 m of a drive.
  if (lastEnd?.endLat != null && lastEnd.endLon != null && prefs.locationEnabled) await saveLocation(userId, lastEnd.endLat, lastEnd.endLon, now, undefined, { moving: lastEnd.mode !== "still" });
  return { ok: true as const, saved };
}

export type DayActivity = {
  date: string;
  steps: number;
  walking_min: number;
  running_min: number;
  vehicle_min: number;
  vehicle_km: number;
  distance_on_foot_km: number;
  /** Minutes the phone was actually measuring (the app open). */
  tracked_min: number;
  /** "sensor" = counted by a motion sensor (the phone's own counter or the browser's accelerometer); "gps" = estimated from walked distance. */
  step_source: "sensor" | "gps" | "mixed" | null;
};

const mins = (a: Date, b: Date) => Math.max(0, Math.round((b.getTime() - a.getTime()) / 60_000));
const round1 = (n: number) => Math.round(n * 10) / 10;

export async function activityForDay(userId: string, timezone: string, day: DateTime): Promise<DayActivity> {
  const from = day.setZone(timezone).startOf("day");
  const rows = await db.activitySegment.findMany({ where: { userId, startAt: { lt: from.plus({ days: 1 }).toJSDate() }, endAt: { gt: from.toJSDate() } }, orderBy: { startAt: "asc" } });
  const out: DayActivity = { date: from.toISODate() ?? "", steps: 0, walking_min: 0, running_min: 0, vehicle_min: 0, vehicle_km: 0, distance_on_foot_km: 0, tracked_min: 0, step_source: null };
  const sources = new Set<string>();
  let footM = 0;
  let carM = 0;
  for (const r of rows) {
    // a segment crossing midnight only counts the part inside this day
    const a = r.startAt < from.toJSDate() ? from.toJSDate() : r.startAt;
    const b = r.endAt > from.plus({ days: 1 }).toJSDate() ? from.plus({ days: 1 }).toJSDate() : r.endAt;
    const share = r.endAt.getTime() > r.startAt.getTime() ? (b.getTime() - a.getTime()) / (r.endAt.getTime() - r.startAt.getTime()) : 1;
    const m = r.mode === "steps" ? 0 : mins(a, b); // a steps-only gap says nothing about what they were doing
    out.tracked_min += m;
    if (r.mode === "walking") out.walking_min += m;
    if (r.mode === "running") out.running_min += m;
    if (r.mode === "vehicle") {
      out.vehicle_min += m;
      carM += r.distanceM * share;
    }
    if (r.mode === "walking" || r.mode === "running") footM += r.distanceM * share;
    if (r.steps && (r.mode === "walking" || r.mode === "running" || r.mode === "steps" || r.stepSource === "native")) {
      out.steps += Math.round(r.steps * share);
      if (r.stepSource) sources.add(r.stepSource === "native" ? "sensor" : r.stepSource);
    }
  }
  out.vehicle_km = round1(carM / 1000);
  out.distance_on_foot_km = round1(footM / 1000);
  out.step_source = sources.size === 0 ? null : sources.size === 2 ? "mixed" : (([...sources][0] as "sensor" | "gps") ?? null);
  return out;
}

/** What they are doing right now — only if the phone reported in the last few minutes. */
export async function currentActivity(userId: string, now = new Date()) {
  const last = await db.activitySegment.findFirst({ where: { userId, mode: { not: "steps" } }, orderBy: { endAt: "desc" } });
  if (!last || now.getTime() - last.endAt.getTime() > 4 * 60_000) return null;
  return { mode: last.mode as Mode, since: last.startAt, ageMin: mins(last.endAt, now), maxSpeedKmh: last.maxSpeedKmh };
}

const near = async (userId: string, lat?: number | null, lon?: number | null) => {
  if (lat == null || lon == null) return null;
  const p = await matchSavedPlace(userId, lat, lon);
  if (p) return p.name;
  const v = await db.locationVisit.findFirst({ where: { userId, lat: { gt: lat - 0.004, lt: lat + 0.004 }, lon: { gt: lon - 0.005, lt: lon + 0.005 }, place: { not: null } }, orderBy: { arrivedAt: "desc" }, select: { lat: true, lon: true, place: true } });
  return v && distanceM(v.lat, v.lon, lat, lon) <= 300 ? `قرب ${v.place}` : null;
};

/** The trips of a day: walks and drives of real length, with where they started and ended when that is known. */
export async function tripsForDay(userId: string, timezone: string, day: DateTime) {
  const from = day.setZone(timezone).startOf("day");
  const rows = await db.activitySegment.findMany({
    where: { userId, mode: { in: ["walking", "running", "vehicle"] }, startAt: { gte: from.toJSDate(), lt: from.plus({ days: 1 }).toJSDate() } },
    orderBy: { startAt: "asc" },
    take: 60,
  });
  const trips: { mode: Mode; from: string; to: string; minutes: number; km: number; steps?: number; start_place: string | null; end_place: string | null }[] = [];
  for (const r of rows) {
    if (r.distanceM < 400 && mins(r.startAt, r.endAt) < 5) continue; // a few steps around the room isn't a trip
    trips.push({
      mode: r.mode as Mode,
      from: DateTime.fromJSDate(r.startAt, { zone: timezone }).toFormat("HH:mm"),
      to: DateTime.fromJSDate(r.endAt, { zone: timezone }).toFormat("HH:mm"),
      minutes: mins(r.startAt, r.endAt),
      km: round1(r.distanceM / 1000),
      ...(r.mode !== "vehicle" && r.steps ? { steps: r.steps } : {}),
      start_place: await near(userId, r.startLat, r.startLon),
      end_place: await near(userId, r.endLat, r.endLon),
    });
  }
  return trips.slice(0, 12);
}
