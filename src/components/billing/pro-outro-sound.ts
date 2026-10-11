/**
 * The sound of the «Pro ended» goodbye, made with the Web Audio API: rain, a sad little bloop when the sunglasses slip off, the crown
 * clinking on the floor (and bouncing), and a sad trombone — wah, wah, wah, waaaah. Same rules as the welcome: only if the browser
 * allows sound, and nothing is queued for later. Returns a function that fades everything out.
 */
export async function playProOutro(): Promise<() => void> {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return () => undefined;
  const ctx = new Ctx();
  try {
    await ctx.resume();
  } catch {
    /* handled below */
  }
  if (ctx.state !== "running") {
    void ctx.close();
    return () => undefined;
  }
  const t0 = ctx.currentTime + 0.05;
  const master = ctx.createGain();
  master.gain.value = 0.6;
  master.connect(ctx.destination);

  // rain: a hiss, shaped, that swells and then thins out
  {
    const buf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const n = ctx.createBufferSource();
    n.buffer = buf;
    n.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 1800;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.07, t0 + 1.4);
    g.gain.setValueAtTime(0.07, t0 + 4);
    g.gain.exponentialRampToValueAtTime(0.02, t0 + 7);
    n.connect(hp).connect(lp).connect(g).connect(master);
    n.start(t0);
    n.stop(t0 + 7.2);
  }

  // the sunglasses slip off: a little downward «bloop»
  {
    const at = t0 + 1.2;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(640, at);
    o.frequency.exponentialRampToValueAtTime(170, at + 0.24);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
    o.connect(g).connect(master);
    o.start(at);
    o.stop(at + 0.35);
  }

  // the crown lands (~2.2 s) and bounces twice, quieter each time
  [
    [2.2, 0.26],
    [2.45, 0.13],
    [2.62, 0.06],
  ].forEach(([when, vol]) => {
    [1568, 2093, 3136].forEach((f, i) => {
      const at = t0 + when;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "triangle";
      o.frequency.value = f * (1 + i * 0.002);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(vol / (1 + i), at + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
      o.connect(g).connect(master);
      o.start(at);
      o.stop(at + 0.35);
    });
  });

  // the sad trombone: wah, wah, wah, waaaah
  {
    const notes: [number, number, number][] = [
      [233.08, 0.5, 0], // Bb3
      [220, 0.5, 0.55], // A3
      [207.65, 0.5, 1.1], // Ab3
      [196, 1.35, 1.65], // G3, then it sags
    ];
    notes.forEach(([f, len, at], i) => {
      const s = t0 + 2.6 + at;
      const o = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(f, s);
      if (i === notes.length - 1) {
        o.frequency.setValueAtTime(f, s + 0.35);
        o.frequency.exponentialRampToValueAtTime(f * 0.86, s + len);
        const vib = ctx.createOscillator();
        const vg = ctx.createGain();
        vib.frequency.value = 5.5;
        vg.gain.setValueAtTime(0, s);
        vg.gain.linearRampToValueAtTime(4, s + len);
        vib.connect(vg).connect(o.frequency);
        vib.start(s);
        vib.stop(s + len + 0.05);
      }
      lp.type = "lowpass";
      lp.Q.value = 3;
      lp.frequency.setValueAtTime(420, s);
      lp.frequency.exponentialRampToValueAtTime(1500, s + len * 0.35); // the «wah» opens…
      lp.frequency.exponentialRampToValueAtTime(380, s + len); // …and closes
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.22, s + 0.06);
      g.gain.setValueAtTime(0.2, s + len - 0.1);
      g.gain.exponentialRampToValueAtTime(0.0001, s + len);
      o.connect(lp).connect(g).connect(master);
      o.start(s);
      o.stop(s + len + 0.05);
    });
  }

  return () => {
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(0, now + 0.5);
    setTimeout(() => { if (ctx.state !== "closed") ctx.close().catch(() => undefined); }, 650);
  };
}
