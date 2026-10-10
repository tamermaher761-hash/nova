/**
 * What is the person doing right now? Decided from two signals that a phone browser really has:
 *   • speed over the last ~15 s (GPS), and
 *   • cadence — footsteps per second from the accelerometer (0 when there is no sensor).
 * Speed alone can't tell a slow walk from a car in traffic, and cadence alone is fooled by a phone shaking in a pocket,
 * so each vetoes the other. Pure functions: tested without a phone.
 */
export type Mode = "still" | "walking" | "running" | "vehicle";

export const MODE_LABEL: Record<Mode, string> = { still: "واقف", walking: "ماشي", running: "عم يركض", vehicle: "بمركبة (سيارة/باص)" };

export function classifyMotion(speedMs: number, cadenceHz: number): Mode {
  if (speedMs >= 6.5) return "vehicle"; // > 23 km/h: no human does that on foot
  if (speedMs >= 3.2 && cadenceHz < 1.3) return "vehicle"; // 11–23 km/h without footsteps: traffic, a bus or a bike
  if (cadenceHz >= 2.2 && speedMs >= 2.0) return "running";
  if (speedMs >= 2.8 && speedMs < 6.5 && cadenceHz >= 1.3) return "running"; // jogging pace with steps
  if (speedMs >= 0.6) return "walking";
  if (cadenceHz >= 0.8) return "walking"; // steps but GPS hasn't caught up (indoors, a lost signal)
  return "still";
}

/** Stride lengths used only when the phone has no motion sensor: steps ≈ distance / stride. */
export const STRIDE_M = { walking: 0.74, running: 1.05 } as const;
export const estimateSteps = (mode: Mode, distanceM: number) => (mode === "walking" || mode === "running" ? Math.round(distanceM / STRIDE_M[mode]) : 0);
