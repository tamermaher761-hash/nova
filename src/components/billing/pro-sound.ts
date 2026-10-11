import { PRO_TIME as T } from "./pro-timeline";

/**
 * The sound of the Pro intro, made on the spot with the Web Audio API (no files): a rising charge, a whoosh that follows the warp,
 * a deep boom with a crack at the flash, a shimmer of notes as the word forms, and a soft chord underneath. Browsers only allow sound
 * after the person has touched the page; if it isn't allowed, nothing plays and nothing is queued for later.
 * Returns a function that fades everything out.
 */
export async function playProIntro(): Promise<() => void> {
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
  master.gain.value = 0.55;
  master.connect(ctx.destination);

  // a small hall for the shimmer: noise that fades out, used as an impulse response
  const impulse = ctx.createBuffer(2, ctx.sampleRate * 2.2, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = impulse.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.6);
  }
  const hall = ctx.createConvolver();
  hall.buffer = impulse;
  const hallGain = ctx.createGain();
  hallGain.gain.value = 0.5;
  hall.connect(hallGain).connect(master);

  const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const noise = () => {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    return s;
  };

  // 1. the charge: a sine that climbs for as long as the orb charges and the tunnel opens
  {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(70, t0);
    o.frequency.exponentialRampToValueAtTime(420, t0 + T.flash);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.22, t0 + T.flash - 0.1);
    g.gain.linearRampToValueAtTime(0, t0 + T.flash + 0.05);
    o.connect(g).connect(master);
    o.start(t0);
    o.stop(t0 + T.flash + 0.1);
  }

  // 2. the warp: filtered noise sweeping upward
  {
    const n = noise();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    f.type = "bandpass";
    f.Q.value = 0.9;
    f.frequency.setValueAtTime(250, t0 + T.warp);
    f.frequency.exponentialRampToValueAtTime(5200, t0 + T.flash);
    g.gain.setValueAtTime(0.0001, t0 + T.warp);
    g.gain.exponentialRampToValueAtTime(0.5, t0 + T.flash - 0.05);
    g.gain.linearRampToValueAtTime(0, t0 + T.flash + 0.1);
    n.connect(f).connect(g).connect(master);
    n.start(t0 + T.warp);
    n.stop(t0 + T.flash + 0.15);
  }

  // 3. the impact: a sub boom, a body of low noise, and a bright crack
  {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(95, t0 + T.flash);
    o.frequency.exponentialRampToValueAtTime(28, t0 + T.flash + 1.5);
    g.gain.setValueAtTime(0.0001, t0 + T.flash);
    g.gain.exponentialRampToValueAtTime(1, t0 + T.flash + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + T.flash + 1.9);
    o.connect(g).connect(master);
    o.start(t0 + T.flash);
    o.stop(t0 + T.flash + 2);

    const n = noise();
    const lp = ctx.createBiquadFilter();
    const ng = ctx.createGain();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(900, t0 + T.flash);
    lp.frequency.exponentialRampToValueAtTime(70, t0 + T.flash + 1.3);
    ng.gain.setValueAtTime(0.0001, t0 + T.flash);
    ng.gain.exponentialRampToValueAtTime(0.9, t0 + T.flash + 0.02);
    ng.gain.exponentialRampToValueAtTime(0.0001, t0 + T.flash + 1.4);
    n.connect(lp).connect(ng).connect(master);
    n.start(t0 + T.flash);
    n.stop(t0 + T.flash + 1.5);

    const c = noise();
    const hp = ctx.createBiquadFilter();
    const cg = ctx.createGain();
    hp.type = "highpass";
    hp.frequency.value = 3200;
    cg.gain.setValueAtTime(0.0001, t0 + T.flash);
    cg.gain.exponentialRampToValueAtTime(0.5, t0 + T.flash + 0.006);
    cg.gain.exponentialRampToValueAtTime(0.0001, t0 + T.flash + 0.5);
    c.connect(hp).connect(cg).connect(master);
    c.connect(hp).connect(hall);
    c.start(t0 + T.flash);
    c.stop(t0 + T.flash + 0.6);
  }

  // 4. the shimmer: an upward run of soft notes as the word is built, ringing in the hall
  [523.25, 659.25, 783.99, 987.77, 1318.5, 1567.98, 2093].forEach((f, i) => {
    const at = t0 + T.formed - 0.35 + i * 0.1;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "triangle";
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.16, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 1.3);
    o.connect(g);
    g.connect(master);
    g.connect(hall);
    o.start(at);
    o.stop(at + 1.4);
  });

  // the cartoon: a squeak when the lightning starts, a boing when the winner drops in, a ding when the sunglasses land
  {
    const sq = ctx.createOscillator();
    const g = ctx.createGain();
    sq.type = "sine";
    sq.frequency.setValueAtTime(900, t0 + T.lightning);
    sq.frequency.exponentialRampToValueAtTime(2100, t0 + T.lightning + 0.12);
    g.gain.setValueAtTime(0.0001, t0 + T.lightning);
    g.gain.exponentialRampToValueAtTime(0.16, t0 + T.lightning + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + T.lightning + 0.16);
    sq.connect(g).connect(master);
    sq.start(t0 + T.lightning);
    sq.stop(t0 + T.lightning + 0.2);

    const at = t0 + 4.7 + 0.5; // lands at ~60% of its 1.1s drop
    const bo = ctx.createOscillator();
    const vib = ctx.createOscillator();
    const vg = ctx.createGain();
    const bg = ctx.createGain();
    bo.type = "sine";
    bo.frequency.setValueAtTime(180, at);
    bo.frequency.exponentialRampToValueAtTime(420, at + 0.12);
    bo.frequency.exponentialRampToValueAtTime(150, at + 0.55);
    vib.frequency.value = 26;
    vg.gain.value = 22;
    vib.connect(vg).connect(bo.frequency);
    bg.gain.setValueAtTime(0.0001, at);
    bg.gain.exponentialRampToValueAtTime(0.34, at + 0.03);
    bg.gain.exponentialRampToValueAtTime(0.0001, at + 0.6);
    bo.connect(bg).connect(master);
    bo.start(at);
    vib.start(at);
    bo.stop(at + 0.65);
    vib.stop(at + 0.65);

    [1760, 2349].forEach((f, i) => {
      const dAt = t0 + 5.85 + i * 0.07;
      const d = ctx.createOscillator();
      const dg = ctx.createGain();
      d.type = "sine";
      d.frequency.value = f;
      dg.gain.setValueAtTime(0.0001, dAt);
      dg.gain.exponentialRampToValueAtTime(0.2, dAt + 0.005);
      dg.gain.exponentialRampToValueAtTime(0.0001, dAt + 1.1);
      d.connect(dg);
      dg.connect(master);
      dg.connect(hall);
      d.start(dAt);
      d.stop(dAt + 1.2);
    });
  }

  // 5. a chord that opens under it and stays a few seconds
  [130.81, 196, 261.63, 329.63].forEach((f) => {
    const at = t0 + T.formed - 0.1;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.09, at + 1.4);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 5.5);
    o.connect(g).connect(master);
    o.start(at);
    o.stop(at + 5.6);
  });

  return () => {
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(0, now + 0.5);
    setTimeout(() => { if (ctx.state !== "closed") ctx.close().catch(() => undefined); }, 650);
  };
}
