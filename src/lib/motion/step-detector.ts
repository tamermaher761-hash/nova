/**
 * Footstep counter from the accelerometer (DeviceMotion, includes gravity), the way a simple pedometer does it:
 * remove gravity with a slow average → smooth → count each upward crossing of a threshold, at a human pace (0.28–2 s apart).
 * Steps only count once a few in a row show up, so waving the phone around doesn't add up. Pure: samples in, steps out.
 */
export class StepDetector {
  private gravity = 9.81;
  private smooth = 0;
  private above = false;
  private lastStepAt = 0;
  private streak: number[] = []; // times of the last candidate steps
  private confirmed = false;
  /** Steps counted so far. */
  steps = 0;

  constructor(private readonly threshold = 1.1) {}

  /** Feed one reading (m/s², with gravity) at time `t` (ms). Returns how many steps this reading added. */
  feed(ax: number, ay: number, az: number, t: number): number {
    const m = Math.hypot(ax, ay, az);
    this.gravity = 0.98 * this.gravity + 0.02 * m;
    this.smooth = 0.65 * this.smooth + 0.35 * (m - this.gravity);

    let added = 0;
    if (!this.above && this.smooth > this.threshold && this.smooth < 18) {
      this.above = true;
      const gap = t - this.lastStepAt;
      if (gap >= 280) {
        if (gap > 2000) {
          this.streak = [];
          this.confirmed = false;
        }
        this.lastStepAt = t;
        if (this.confirmed) added = 1;
        else {
          this.streak.push(t);
          if (this.streak.length >= 4) {
            this.confirmed = true;
            added = this.streak.length; // the first steps of a walk count too
            this.streak = [];
          }
        }
      }
    } else if (this.above && this.smooth < this.threshold * 0.4) this.above = false;
    this.steps += added;
    return added;
  }
}
