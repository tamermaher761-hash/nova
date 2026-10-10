/**
 * The phone's own step counter (Android TYPE_STEP_COUNTER) only ever goes up: it is the number of steps since the last reboot.
 * Steps between two readings = the difference — also for the hours the app was closed. After a reboot the counter starts again
 * from 0, so a smaller value means "everything it shows now is new". The very first reading has nothing to compare with.
 */
export function counterDelta(previous: number | null, now: number): number {
  if (previous == null || !Number.isFinite(previous) || !Number.isFinite(now) || now < 0) return 0;
  return now >= previous ? Math.round(now - previous) : Math.round(now);
}

/** A stretch longer than this without the app running is a "gap": only its steps are known, not what the person was doing. */
export const GAP_MS = 90_000;
