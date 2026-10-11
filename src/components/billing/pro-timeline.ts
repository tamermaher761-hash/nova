/**
 * Seconds from the start of the Pro intro. The CSS delays in globals.css (.nova-pro-*) and the sound (pro-sound.ts) follow the
 * same schedule, so change them together.
 *
 *   0.0  an orb charges, particles spiral into it
 *   0.9  the warp tunnel opens and speeds up; the camera pushes in
 *   1.7  lightning strikes the centre
 *   2.6  FLASH: a shock wave, a lens flare, the screen shakes; everything bursts into particles
 *   2.85 the particles fly back and build the word
 *   4.55 the real letters take over with a light sweep; the cinema bars open; three rings begin to orbit the word
 *   5.4  the particles let go and drift away; what you now have rises line by line
 *   6.9  the button
 */
export const PRO_TIME = {
  warp: 0.9,
  lightning: 1.7,
  flash: 2.6,
  form: 2.85,
  formed: 4.55,
  release: 5.4,
} as const;
