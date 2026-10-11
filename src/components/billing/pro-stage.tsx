"use client";

import { useEffect, useRef, type RefObject } from "react";
import { PRO_TIME as T } from "./pro-timeline";

type Star = { a: number; r: number; z: number };
type Dot = { x: number; y: number; vx: number; vy: number; tx: number; ty: number; delay: number; size: number; violet: boolean; ox: number; oy: number; seed: number };
type Orbiter = { a: number; ring: number; size: number };
type Confetti = { x: number; y: number; vx: number; vy: number; rot: number; spin: number; w: number; h: number; col: string };

const TAU = Math.PI * 2;
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ease = (p: number) => 1 - Math.pow(1 - clamp(p), 3);
const easeIn = (p: number) => Math.pow(clamp(p), 2.2);

/** A jagged bolt from (x0,y0) to (x1,y1): the midpoint is pushed sideways again and again. */
function bolt(x0: number, y0: number, x1: number, y1: number, spread: number, depth = 6): [number, number][] {
  let pts: [number, number][] = [[x0, y0], [x1, y1]];
  for (let d = 0; d < depth; d++) {
    const next: [number, number][] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const nx = -(by - ay);
      const ny = bx - ax;
      const len = Math.hypot(nx, ny) || 1;
      const off = (Math.random() - 0.5) * spread;
      next.push([(ax + bx) / 2 + (nx / len) * off, (ay + by) / 2 + (ny / len) * off], [bx, by]);
    }
    pts = next;
    spread *= 0.52;
  }
  return pts;
}

/**
 * The film of the Pro intro, drawn on a canvas (the schedule is in pro-timeline.ts):
 *  · an orb charges while particles spiral into it · a warp tunnel of stars, faster and faster · lightning strikes the centre
 *  · FLASH: shock rings, and everything bursts into ~2,400 particles that fly back in and build the word that is in `target`
 *    (sampled from its real font) · the particles let go and drift away · three rings of light keep orbiting the word in 3D
 *  Everything is also copied, small and blurred, onto a second canvas laid over the first with «screen»: that is the bloom.
 * Nothing here touches React state: one requestAnimationFrame loop, started once, cleaned up on unmount.
 */
export function ProStage({ target }: { target: RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const glowRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const glow = glowRef.current;
    const ctx = canvas?.getContext("2d");
    const gctx = glow?.getContext("2d");
    if (!canvas || !glow || !ctx || !gctx) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // A phone gets a lighter film: fewer particles and stars, a sharper-but-smaller canvas, a smaller bloom.
    const weak = window.innerWidth < 768 || (navigator.hardwareConcurrency ?? 8) <= 4;
    let w = 0;
    let h = 0;
    let cyFrac = 0.36;
    const resize = () => {
      const dpr = Math.min(weak ? 1.25 : 1.75, window.devicePixelRatio || 1);
      cyFrac = (parseFloat(getComputedStyle(canvas).getPropertyValue("--cy")) || 36) / 100; // where the word sits (a phone puts it higher)
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      glow.width = Math.max(1, Math.round(w / (weak ? 8 : 5)));
      glow.height = Math.max(1, Math.round(h / (weak ? 8 : 5)));
    };
    resize();
    window.addEventListener("resize", resize);

    const cx = () => w / 2;
    const cy = () => h * cyFrac;
    const reach = () => Math.hypot(w, h) * 0.5;

    // ── the word, as points ────────────────────────────────────────────────────────────────────────────────────────
    const points: { x: number; y: number }[] = [];
    let wordWidth = 0;
    const sampleWord = () => {
      const el = target.current;
      const text = (el?.getAttribute("aria-label") || "PRO").toUpperCase();
      const css = el ? getComputedStyle(el) : null;
      const size = css ? parseFloat(css.fontSize) : Math.min(w * 0.22, 140);
      const spacing = size * 0.12;
      const off = document.createElement("canvas");
      off.width = Math.ceil(size * (text.length * 1.1 + 1));
      off.height = Math.ceil(size * 1.5);
      const o = off.getContext("2d");
      if (!o) return;
      o.font = `200 ${size}px ${css?.fontFamily ?? "sans-serif"}`;
      o.fillStyle = "#fff";
      o.textBaseline = "middle";
      const withSpacing = o as CanvasRenderingContext2D & { letterSpacing?: string };
      if ("letterSpacing" in withSpacing) withSpacing.letterSpacing = `${spacing}px`;
      const widthOf = o.measureText(text).width;
      o.fillText(text, (off.width - widthOf) / 2, off.height / 2);
      const data = o.getImageData(0, 0, off.width, off.height).data;
      const gap = Math.max(3, Math.round(size / 60));
      const rect = el?.getBoundingClientRect();
      wordWidth = rect?.width ?? widthOf;
      const ox = (rect ? rect.left + rect.width / 2 : cx()) - off.width / 2;
      const oy = (rect ? rect.top + rect.height / 2 : cy()) - off.height / 2;
      for (let y = 0; y < off.height; y += gap) {
        for (let x = 0; x < off.width; x += gap) {
          if (data[(y * off.width + x) * 4 + 3] > 140) points.push({ x: x + ox, y: y + oy });
        }
      }
    };

    // ── the cast ───────────────────────────────────────────────────────────────────────────────────────────────────
    const spiral = Array.from({ length: weak ? 100 : 190 }, () => ({ a: Math.random() * TAU, r: 0.35 + Math.random() * 0.65, turns: 2.2 + Math.random() * 2.2, size: 1 + Math.random() * 1.8, late: Math.random() * 0.25 }));
    const stars: Star[] = Array.from({ length: weak ? 300 : 600 }, () => ({ a: Math.random() * TAU, r: 0.05 + Math.random() * 1.15, z: 0.04 + Math.random() * 0.96 }));
    const dots: Dot[] = [];
    const orbiters: Orbiter[] = [];
    for (let ring = 0; ring < 3; ring++) for (let i = 0; i < (weak ? 42 : 70); i++) orbiters.push({ a: (i / (weak ? 42 : 70)) * TAU + ring, ring, size: 1.1 + Math.random() * 1.6 });
    const confetti: Confetti[] = [];
    let confettiDone = false;
    const palette = ["255,255,255", "216,216,224", "140,165,255", "91,124,255", "150,150,160"];
    let built = false;
    const build = () => {
      sampleWord();
      const step = Math.max(1, Math.ceil(points.length / (weak ? 1300 : 2400)));
      for (let i = 0; i < points.length; i += step) {
        const p = points[i];
        const a = Math.random() * TAU;
        const v = 300 + Math.random() * 1700;
        dots.push({ x: cx(), y: cy(), vx: Math.cos(a) * v, vy: Math.sin(a) * v, tx: p.x, ty: p.y, delay: Math.random() * 0.6, size: 1.2 + Math.random() * 1.5, violet: Math.random() < 0.55, ox: (Math.random() - 0.5) * 3, oy: (Math.random() - 0.5) * 3, seed: Math.random() * TAU });
      }
      built = true;
    };

    const glowDot = (x: number, y: number, size: number, col: string, a: number) => {
      ctx.fillStyle = `rgba(${col},${0.07 * a})`;
      ctx.fillRect(x - size * 2.2, y - size * 2.2, size * 4.4, size * 4.4);
      ctx.fillStyle = `rgba(${col},${0.95 * a})`;
      ctx.fillRect(x - size / 2, y - size / 2, size, size);
    };

    // ── one frame ──────────────────────────────────────────────────────────────────────────────────────────────────
    const t0 = performance.now();
    let last = t0;
    let raf = 0;
    let released = false;
    let boltsAt = -1;
    let bolts: [number, number][][] = [];
    const frame = (now: number) => {
      const t = (now - t0) / 1000;
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";

      // 0. the charge: an orb of light that swells while particles spiral into it
      if (t < T.flash) {
        const charge = clamp(t / T.flash);
        const orbR = 5 + easeIn(charge) * 46 + Math.sin(t * 14) * 1.5 * charge;
        const g = ctx.createRadialGradient(cx(), cy(), 0, cx(), cy(), orbR * 4);
        g.addColorStop(0, `rgba(255,255,255,${0.35 + charge * 0.6})`);
        g.addColorStop(0.2, `rgba(140,165,255,${0.4 + charge * 0.4})`);
        g.addColorStop(1, "rgba(91,124,255,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx(), cy(), orbR * 4, 0, TAU);
        ctx.fill();
        if (t < T.warp + 0.4) {
          for (const s of spiral) {
            const p = ease((t - s.late) / (T.warp - 0.1));
            if (p <= 0 || p >= 1) continue;
            const r = s.r * reach() * 0.9 * (1 - p);
            const a = s.a + p * s.turns * TAU * 0.5;
            glowDot(cx() + Math.cos(a) * r, cy() + Math.sin(a) * r * 0.62, s.size, "220,213,255", clamp(p * 2) * clamp((1 - p) * 4));
          }
        }
      }

      // 1. the warp tunnel
      if (t >= T.warp && t < T.flash + 0.35) {
        const speed = 0.12 + Math.pow((t - T.warp) / (T.flash - T.warp), 3) * 3.8;
        const fade = t < T.flash ? 1 : clamp(1 - (t - T.flash) / 0.35);
        const R = reach() * 0.16;
        ctx.lineCap = "round";
        for (const s of stars) {
          if (t < T.flash) s.z -= speed * dt;
          if (s.z <= 0.02) {
            s.z = 1;
            s.a = Math.random() * TAU;
            s.r = 0.05 + Math.random() * 1.15;
          }
          const zPrev = Math.min(1, s.z + speed * 0.1);
          const px = Math.cos(s.a) * s.r;
          const py = Math.sin(s.a) * s.r;
          const near = 1 - s.z;
          ctx.strokeStyle = `rgba(${200 + near * 55}, ${195 + near * 60}, 255, ${clamp(near * 1.6) * fade})`;
          ctx.lineWidth = 0.8 + near * 3;
          ctx.beginPath();
          ctx.moveTo(cx() + (px / zPrev) * R, cy() + (py / zPrev) * R);
          ctx.lineTo(cx() + (px / s.z) * R, cy() + (py / s.z) * R);
          ctx.stroke();
        }
      }

      // 2. lightning strikes the centre, a few bolts at a time, redrawn every ~70 ms
      if (t >= T.lightning && t < T.flash) {
        if (t - boltsAt > 0.07) {
          boltsAt = t;
          const n = weak ? 2 : 2 + Math.floor(Math.random() * 3);
          bolts = Array.from({ length: n }, () => {
            const side = Math.random() * TAU;
            return bolt(cx() + Math.cos(side) * w * 0.6, cy() + Math.sin(side) * h * 0.7, cx() + (Math.random() - 0.5) * 24, cy() + (Math.random() - 0.5) * 24, Math.hypot(w, h) * 0.22);
          });
        }
        const power = clamp((t - T.lightning) / (T.flash - T.lightning));
        ctx.lineJoin = "round";
        for (const b of bolts) {
          for (const [lw, col] of [[7, `rgba(91,124,255,${0.18 * power + 0.06})`], [2.6, `rgba(179,195,255,${0.55 + power * 0.4})`], [1, "rgba(255,255,255,0.95)"]] as const) {
            ctx.lineWidth = lw;
            ctx.strokeStyle = col;
            ctx.beginPath();
            b.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
            ctx.stroke();
          }
        }
      }

      // 3. the shock rings
      if (t >= T.flash && t < T.flash + 1.8) {
        for (let i = 0; i < 4; i++) {
          const r = (t - T.flash - i * 0.13) * 1700;
          if (r <= 0) continue;
          const a = clamp(1 - r / (Math.hypot(w, h) * 0.85));
          ctx.lineWidth = 3.5 - i * 0.7;
          ctx.strokeStyle = `rgba(${i ? "140,165,255" : "255,255,255"}, ${a * 0.85})`;
          ctx.beginPath();
          ctx.arc(cx(), cy(), r, 0, TAU);
          ctx.stroke();
        }
      }

      // 4. the particles: burst, build the word, release
      if (t >= T.flash) {
        if (!built) build();
        const sinceRelease = t - T.release;
        if (sinceRelease >= 0 && !released) {
          released = true;
          for (const d of dots) {
            const a = Math.atan2(d.y - cy(), d.x - cx()) + (Math.random() - 0.5) * 0.9;
            const v = 70 + Math.random() * 260;
            d.vx = Math.cos(a) * v;
            d.vy = Math.sin(a) * v - 30;
          }
        }
        for (const d of dots) {
          const te = t - T.form - d.delay;
          if (!released) {
            if (te < 0) {
              d.vx *= Math.pow(0.9, dt * 60 * 0.4);
              d.vy *= Math.pow(0.9, dt * 60 * 0.4);
            } else {
              const k = 34 + (1 - ease(te / 1.2)) * 6;
              const c = 8.5;
              d.vx += ((d.tx + d.ox * Math.sin(t * 2 + d.seed) - d.x) * k - d.vx * c) * dt;
              d.vy += ((d.ty + d.oy * Math.cos(t * 2.3 + d.seed) - d.y) * k - d.vy * c) * dt;
            }
          } else {
            d.vx *= Math.pow(0.985, dt * 60);
            d.vy *= Math.pow(0.985, dt * 60);
          }
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          const a = clamp((t - T.flash) / 0.25) * (released ? clamp(1 - sinceRelease / 2.4) : 1);
          if (a > 0.01) glowDot(d.x, d.y, d.size, d.violet ? "140,165,255" : "255,255,255", a);
        }
      }

      // 5. three rings of light orbiting the word in 3D
      if (t >= T.formed - 0.2 && wordWidth > 0) {
        const grow = ease((t - (T.formed - 0.2)) / 1.1);
        const base = wordWidth * 0.62 * (0.7 + grow * 0.3);
        const tilts = [0.42, -0.5, 1.15];
        const speeds = [0.55, -0.4, 0.3];
        const F = 900;
        for (const o of orbiters) {
          const th = o.a + t * speeds[o.ring];
          const rad = base * (1 + o.ring * 0.13);
          const x = Math.cos(th) * rad;
          const y0 = Math.sin(th) * rad * 0.34;
          const z0 = Math.sin(th) * rad * 0.9;
          const tilt = tilts[o.ring];
          const y = y0 * Math.cos(tilt) - z0 * Math.sin(tilt);
          const z = y0 * Math.sin(tilt) + z0 * Math.cos(tilt);
          const sc = F / (F + z);
          const a = grow * clamp(0.35 + (z / rad + 1) * 0.35);
          glowDot(cx() + x * sc, cy() + y * sc, o.size * sc, o.ring === 1 ? "255,255,255" : "140,165,255", a);
        }
      }

      // 6. confetti pours from the top when the word is revealed, and the reveal sends out one more ring
      if (t >= T.formed) {
        if (!confettiDone) {
          confettiDone = true;
          const n = weak ? 90 : 170;
          for (let i = 0; i < n; i++) {
            confetti.push({ x: Math.random() * w, y: -20 - Math.random() * h * 0.5, vx: (Math.random() - 0.5) * 80, vy: 90 + Math.random() * 190, rot: Math.random() * TAU, spin: (Math.random() - 0.5) * 9, w: 5 + Math.random() * 6, h: 3 + Math.random() * 4, col: palette[Math.floor(Math.random() * palette.length)] });
          }
        }
        const r = (t - T.formed) * 1500;
        if (r > 0 && r < Math.hypot(w, h)) {
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = `rgba(179,195,255,${clamp(1 - r / Math.hypot(w, h)) * 0.7})`;
          ctx.beginPath();
          ctx.arc(cx(), cy(), r, 0, TAU);
          ctx.stroke();
        }
        ctx.globalCompositeOperation = "source-over";
        for (const c of confetti) {
          c.vy += 40 * dt;
          c.x += (c.vx + Math.sin(t * 3 + c.rot) * 30) * dt;
          c.y += c.vy * dt;
          c.rot += c.spin * dt;
          if (c.y > h + 20) continue;
          ctx.save();
          ctx.translate(c.x, c.y);
          ctx.rotate(c.rot);
          ctx.scale(1, Math.cos(c.rot * 1.7));
          ctx.fillStyle = `rgba(${c.col},0.92)`;
          ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
          ctx.restore();
        }
        ctx.globalCompositeOperation = "lighter";
      }

      // the bloom: a small copy of the frame, blurred and laid over it by CSS
      gctx.clearRect(0, 0, glow.width, glow.height);
      gctx.drawImage(canvas, 0, 0, glow.width, glow.height);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [target]);

  return (
    <>
      <canvas ref={ref} aria-hidden className="nova-pro-canvas" />
      <canvas ref={glowRef} aria-hidden className="nova-pro-bloom" />
    </>
  );
}
