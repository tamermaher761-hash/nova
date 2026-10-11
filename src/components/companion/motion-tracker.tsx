"use client";

import { useEffect } from "react";
import { classifyMotion, estimateSteps, type Mode } from "@/lib/motion/classify";
import { StepDetector } from "@/lib/motion/step-detector";
import { SegmentBuilder, type Segment } from "@/lib/motion/segments";
import { GAP_MS, counterDelta } from "@/lib/motion/native-steps";
import { useT } from "@/lib/i18n/client";

export const ACTIVITY_FLAG = "nova:activity";
const WINDOW_MS = 15_000;
const GOOD_FIX_M = 50; // a worse fix never counts as movement (Wi-Fi guesses jump hundreds of metres)

// ── the native shell (Capacitor, see /mobile) ─────────────────────────────────────────────────────────────────────────
// Inside the phone app the page can keep tracking with the screen off (a foreground service) and read the phone's own step
// counter. The bridge object is injected by the app, so nothing from Capacitor is bundled into the website.
// A remote page gets `Capacitor.Plugins.<Name>` from the shell (the native side injects it); `registerPlugin` only exists when @capacitor/core is bundled.
type Cap = { isNativePlatform?: () => boolean; getPlatform?: () => string; platform?: string; Plugins?: Record<string, unknown>; registerPlugin?: <T>(name: string) => T };
const cap = () => (typeof window === "undefined" ? undefined : (window as unknown as { Capacitor?: Cap }).Capacitor);
export const isNativeApp = () => {
  const c = cap();
  return Boolean(c?.isNativePlatform?.() ?? ((c?.getPlatform?.() ?? c?.platform) && (c?.getPlatform?.() ?? c?.platform) !== "web"));
};

type BgLocation = { latitude: number; longitude: number; accuracy: number; speed: number | null; time: number };
type BgPlugin = {
  addWatcher(o: { backgroundTitle?: string; backgroundMessage?: string; requestPermissions?: boolean; distanceFilter?: number }, cb: (l?: BgLocation, e?: { code?: string }) => void): Promise<string>;
  removeWatcher(o: { id: string }): Promise<void>;
};
type MotionPlugin = {
  askPermissions(): Promise<{ granted: boolean }>;
  getStepCounter?(): Promise<{ counter: number; at: number }>; // Android
  getStepsBetween?(o: { from: number; to: number }): Promise<{ steps: number }>; // iOS
};
const plugin = <T,>(name: string): T | null => {
  try {
    const c = cap();
    return (c?.Plugins?.[name] as T | undefined) ?? c?.registerPlugin?.<T>(name) ?? null;
  } catch {
    return null;
  }
};

const store = {
  get<T>(k: string): T | null {
    try {
      const v = localStorage.getItem(k);
      return v ? (JSON.parse(v) as T) : null;
    } catch {
      return null;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
};

const isOn = () => {
  try {
    return localStorage.getItem(ACTIVITY_FLAG) === "on" && ("geolocation" in navigator || isNativeApp());
  } catch {
    return false;
  }
};

const metres = (aLat: number, aLon: number, bLat: number, bLon: number) => {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(bLat - aLat) / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLon - aLon) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/** Motion access (iPhone asks on a tap; in the phone app Android asks for step counting + the notification). Call from the settings switch. */
export async function askMotionPermission(): Promise<boolean> {
  if (isNativeApp()) {
    try {
      return Boolean((await plugin<MotionPlugin>("NovaMotion")?.askPermissions())?.granted);
    } catch {
      return false;
    }
  }
  const D = (typeof DeviceMotionEvent !== "undefined" ? DeviceMotionEvent : null) as (typeof DeviceMotionEvent & { requestPermission?: () => Promise<string> }) | null;
  if (!D) return false;
  if (typeof D.requestPermission !== "function") return true;
  try {
    return (await D.requestPermission()) === "granted";
  } catch {
    return false;
  }
}

type Seen = { counter?: number; at: number };
const SEEN_KEY = "nova:native-seen";

/**
 * Movement tracking while Oplex is open (browser: GPS + accelerometer) or, in the phone app, all the time (background location
 * service + the phone's own step counter). Everything becomes still / walking / running / vehicle segments with steps and distance.
 */
export function MotionTracker() {
  const tx = useT();
  useEffect(() => {
    if (!isOn()) return;
    const native = isNativeApp();
    const isIos = (cap()?.getPlatform?.() ?? cap()?.platform) === "ios";
    const motion = native ? plugin<MotionPlugin>("NovaMotion") : null;
    const detector = new StepDetector();
    const builder = new SegmentBuilder();
    let queue: Segment[] = [];
    let sensorSeen = false;
    let stopped = false;

    // the current window
    let t0 = Date.now();
    let stepsAt = 0;
    let dist = 0;
    let maxMs = 0;
    const speeds: number[] = [];
    let first: { lat: number; lon: number } | undefined;
    let last: { lat: number; lon: number; t: number } | null = null;
    let lastTick = store.get<Seen>(SEEN_KEY)?.at ?? Date.now();

    const reset = () => {
      t0 = Date.now();
      stepsAt = detector.steps;
      dist = 0;
      maxMs = 0;
      speeds.length = 0;
      first = last ? { lat: last.lat, lon: last.lon } : undefined;
      sensorSeen = false;
    };

    const send = (segs: Segment[], keepalive = false) => {
      queue = [...queue, ...segs].slice(-200);
      if (!queue.length) return;
      const batch = queue.slice(0, 40);
      void fetch("/api/activity", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ segments: batch }), keepalive })
        .then((r) => {
          if (r.ok || r.status === 400 || r.status === 409 || r.status === 402) queue = queue.slice(batch.length); // 409 = tracking was turned off: stop piling up
        })
        .catch(() => undefined); // offline: kept for the next try
    };

    const onFix = (lat: number, lon: number, accuracy: number, speed: number | null, t: number) => {
      if (accuracy > GOOD_FIX_M) return;
      if (last) {
        const dt = (t - last.t) / 1000;
        const d = metres(last.lat, last.lon, lat, lon);
        const v = speed != null && speed >= 0 ? speed : dt > 0 ? d / dt : 0;
        const jitter = d < Math.max(5, accuracy * 0.5) && v < 0.8; // standing still drifts a few metres: not movement
        if (dt > 0 && d / dt < 70 && !jitter) {
          dist += d;
          speeds.push(v);
          maxMs = Math.max(maxMs, v);
        } else if (jitter) speeds.push(0);
      }
      last = { lat, lon, t };
      first ??= { lat, lon };
    };

    /** Steps between two times from the phone's own counter, or null when it can't be read. Android: a counter since boot → difference to the last reading. */
    const nativeSteps = async (from: number, to: number): Promise<number | null> => {
      if (!motion) return null;
      try {
        if (isIos && motion.getStepsBetween) return (await motion.getStepsBetween({ from, to })).steps;
        if (motion.getStepCounter) {
          const r = await motion.getStepCounter();
          const prev = store.get<Seen>(SEEN_KEY);
          store.set(SEEN_KEY, { counter: r.counter, at: to });
          return counterDelta(prev?.counter ?? null, r.counter);
        }
      } catch {
        // no sensor / no permission → the caller estimates from distance
      }
      return null;
    };

    const tick = async () => {
      if (stopped) return;
      if (!native && document.visibilityState !== "visible") return;
      const t1 = Date.now();
      const secs = Math.max(1, (t1 - t0) / 1000);

      // The app wasn't running for a while: the phone's counter still knows the steps, nothing else is known about that time.
      if (native && t1 - lastTick > GAP_MS + WINDOW_MS) {
        const gap = await nativeSteps(lastTick, t1);
        if (gap && gap > 0) send([{ mode: "steps", startAt: lastTick, endAt: t1, steps: gap, distanceM: 0, maxSpeedKmh: 0, stepSource: "native" }]);
        lastTick = t1;
        store.set(SEEN_KEY, { ...(store.get<Seen>(SEEN_KEY) ?? {}), at: t1 });
        reset();
        return;
      }

      const speedMs = speeds.length ? speeds.reduce((s, v) => s + v, 0) / speeds.length : dist / secs;
      const counted = native ? await nativeSteps(t0, t1) : null;
      const sensorSteps = detector.steps - stepsAt;
      const cadence = counted != null ? counted / secs : sensorSeen ? sensorSteps / secs : 0;
      const mode: Mode = classifyMotion(speedMs, cadence);
      let steps: number;
      let stepSource: Segment["stepSource"];
      if (counted != null) [steps, stepSource] = [counted, counted ? "native" : null];
      else if (sensorSeen && (mode === "walking" || mode === "running")) [steps, stepSource] = [sensorSteps, sensorSteps ? "sensor" : null];
      else [steps, stepSource] = [estimateSteps(mode, dist), estimateSteps(mode, dist) ? "gps" : null];
      lastTick = t1;
      if (native) store.set(SEEN_KEY, { ...(store.get<Seen>(SEEN_KEY) ?? {}), at: t1 });
      const done = builder.add({ t0, t1, mode, steps, distanceM: Math.round(dist), maxSpeedKmh: Math.round(maxMs * 3.6), start: first, end: last ? { lat: last.lat, lon: last.lon } : undefined, stepSource });
      reset();
      if (done.length) send(done);
      else if (queue.length) send([]); // retry what failed earlier
    };

    let stopLocation = () => {};
    if (native) {
      const bg = plugin<BgPlugin>("BackgroundGeolocation");
      let id: string | null = null;
      void bg
        ?.addWatcher({ backgroundTitle: "Oplex", backgroundMessage: tx("عم يعدّ خطواتك ويتتبّع حركتك"), requestPermissions: true, distanceFilter: 3 }, (l) => {
          if (l) onFix(l.latitude, l.longitude, l.accuracy, l.speed, l.time || Date.now());
        })
        .then((wid) => {
          if (stopped) void bg.removeWatcher({ id: wid });
          else id = wid;
        })
        .catch(() => undefined);
      stopLocation = () => {
        if (id) void bg?.removeWatcher({ id });
      };
    } else {
      const wid = navigator.geolocation.watchPosition((p) => onFix(p.coords.latitude, p.coords.longitude, p.coords.accuracy, p.coords.speed, p.timestamp || Date.now()), () => undefined, { enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 });
      stopLocation = () => navigator.geolocation.clearWatch(wid);
    }

    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (a?.x == null || a.y == null || a.z == null) return;
      sensorSeen = true;
      detector.feed(a.x, a.y, a.z, Date.now());
    };
    if (!native) window.addEventListener("devicemotion", onMotion);

    const timer = setInterval(() => void tick(), WINDOW_MS);
    if (native) void tick(); // in the phone app: fill whatever happened while the app was closed right away
    const onVis = () => {
      if (document.visibilityState === "hidden") {
        if (!native) send(builder.flush(), true); // the browser stops the sensors with the screen: what we have is sent now
      } else {
        if (!native) reset();
        else void tick();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stopped = true;
      clearInterval(timer);
      stopLocation();
      window.removeEventListener("devicemotion", onMotion);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [tx]);
  return null;
}
