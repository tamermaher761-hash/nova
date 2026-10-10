import type { Mode as MotionMode } from "./classify";
type Mode = MotionMode | "steps";

/** What the phone measured over one ~15 s window. */
export type Window = { t0: number; t1: number; mode: Mode; steps: number; distanceM: number; maxSpeedKmh: number; start?: { lat: number; lon: number }; end?: { lat: number; lon: number }; stepSource: "sensor" | "native" | "gps" | null };
export type Segment = { mode: Mode; startAt: number; endAt: number; steps: number; distanceM: number; maxSpeedKmh: number; startLat?: number; startLon?: number; endLat?: number; endLon?: number; stepSource: "sensor" | "native" | "gps" | null };

const MAX_SEGMENT_MS = 5 * 60_000; // long walks are sent in pieces, so nothing is lost if the app closes

/**
 * Joins consecutive windows of the same mode into one segment. A mode change needs two windows in a row (a single odd window —
 * a red light, a GPS blip — doesn't split a drive). `add` returns the segments that are finished and ready to send.
 */
export class SegmentBuilder {
  private cur: Segment | null = null;
  private pending: Window | null = null;

  private start(w: Window): Segment {
    return { mode: w.mode, startAt: w.t0, endAt: w.t1, steps: 0, distanceM: 0, maxSpeedKmh: 0, startLat: w.start?.lat, startLon: w.start?.lon, stepSource: w.stepSource };
  }
  private extend(s: Segment, w: Window) {
    s.endAt = w.t1;
    s.steps += w.steps;
    s.distanceM += w.distanceM;
    s.maxSpeedKmh = Math.max(s.maxSpeedKmh, w.maxSpeedKmh);
    if (w.end) [s.endLat, s.endLon] = [w.end.lat, w.end.lon];
    if (w.stepSource === "sensor" || !s.stepSource) s.stepSource = w.stepSource ?? s.stepSource;
  }

  add(w: Window): Segment[] {
    const done: Segment[] = [];
    if (!this.cur) {
      this.cur = this.start(w);
      this.extend(this.cur, w);
      return done;
    }
    if (w.mode === this.cur.mode) {
      if (this.pending) this.extend(this.cur, this.pending); // the odd window was noise: keep it in the segment
      this.pending = null;
      this.extend(this.cur, w);
    } else if (this.pending && this.pending.mode === w.mode) {
      done.push(this.cur); // two windows agree on the new mode → really changed
      this.cur = this.start(this.pending);
      this.extend(this.cur, this.pending);
      this.extend(this.cur, w);
      this.pending = null;
    } else this.pending = w;
    if (this.cur.endAt - this.cur.startAt >= MAX_SEGMENT_MS) {
      done.push(this.cur);
      this.cur = null;
      this.pending = null;
    }
    return done;
  }

  /** What is in progress (sent when the app is closing or hidden). */
  flush(): Segment[] {
    const out: Segment[] = [];
    if (this.cur) {
      if (this.pending) this.extend(this.cur, this.pending);
      out.push(this.cur);
    }
    this.cur = null;
    this.pending = null;
    return out;
  }
}
