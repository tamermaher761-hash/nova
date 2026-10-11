"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Volume2, VolumeX } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { refreshBilling, useBilling } from "./billing-client";
import { playProOutro } from "./pro-outro-sound";
import { ProMascot } from "./pro-mascot";

const SOUND_KEY = "nova:sound"; // the same switch as the welcome's
const soundOff = () => {
  try {
    return typeof window !== "undefined" && localStorage.getItem(SOUND_KEY) === "off";
  } catch {
    return false;
  }
};

/** Grey rain across the whole screen: a few hundred slanted streaks, thickening over the first seconds. */
function SadRain() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let w = 0;
    let h = 0;
    const resize = () => {
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);
    const weak = window.innerWidth < 768;
    const drops = Array.from({ length: weak ? 110 : 220 }, () => ({ x: Math.random(), y: Math.random(), len: 10 + Math.random() * 22, v: 0.9 + Math.random() * 1.1, a: 0.1 + Math.random() * 0.22 }));
    const t0 = performance.now();
    let last = t0;
    let raf = 0;
    const frame = (now: number) => {
      const t = (now - t0) / 1000;
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, h);
      const density = Math.min(1, 0.25 + t / 2.2);
      ctx.lineWidth = 1.2;
      ctx.lineCap = "round";
      drops.forEach((d, i) => {
        d.y += d.v * dt * 1.15;
        d.x -= d.v * dt * 0.16;
        if (d.y > 1.05) {
          d.y = -0.05;
          d.x = Math.random() * 1.2;
        }
        if (i / drops.length > density) return;
        const x = d.x * w;
        const y = d.y * h;
        ctx.strokeStyle = `rgba(200,200,215,${d.a})`;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - d.len * 0.18, y + d.len);
        ctx.stroke();
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);
  return <canvas ref={ref} aria-hidden className="nova-sad-rain" />;
}

/**
 * The goodbye, the first time someone enters the chat after their Pro ended (it ran out, or it was taken away). The same cartoon who
 * celebrated is back — in the rain, the sunglasses slip off, the crown falls and clinks, the letters of PRO drop one by one, he goes
 * grey and cries, a sad trombone plays — and then, gently, what is left and the way back. It shows once per ended period.
 */
export function ProOutro() {
  const t = useT();
  const b = useBilling();
  const [closing, setClosing] = useState(false);
  const [gone, setGone] = useState(false);
  const [muted, setMuted] = useState(soundOff);
  const tilt = useRef<HTMLDivElement>(null);
  const stopSound = useRef<(() => void) | null>(null);
  const show = Boolean(b?.status.proEnded) && !gone;

  const close = () => {
    if (closing) return;
    setClosing(true);
    stopSound.current?.();
    void fetch("/api/billing/outro-seen", { method: "POST" })
      .catch(() => undefined)
      .finally(() => refreshBilling());
    setTimeout(() => setGone(true), 600);
  };

  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    let alive = true;
    const buzz: ReturnType<typeof setTimeout>[] = [];
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches && "vibrate" in navigator) {
      buzz.push(setTimeout(() => navigator.vibrate([110, 70, 110]), 2250), setTimeout(() => navigator.vibrate(380), 2700));
    }
    if (!soundOff() && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      void playProOutro().then((stop) => {
        if (alive) stopSound.current = stop;
        else stop();
      });
    }
    return () => {
      alive = false;
      window.removeEventListener("keydown", onKey);
      buzz.forEach(clearTimeout);
      navigator.vibrate?.(0);
      stopSound.current?.();
      stopSound.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `close` only reads `closing`; re-binding on every change isn't needed
  }, [show]);

  const toggleSound = () => {
    const next = !muted;
    setMuted(next);
    try {
      localStorage.setItem(SOUND_KEY, next ? "off" : "on");
    } catch {
      /* private mode */
    }
    if (next) {
      stopSound.current?.();
      stopSound.current = null;
    }
  };

  const lean = (e: PointerEvent<HTMLDivElement>) => {
    const el = tilt.current;
    if (!el) return;
    el.style.setProperty("--px", String((e.clientX / window.innerWidth - 0.5) * 2));
    el.style.setProperty("--py", String((e.clientY / window.innerHeight - 0.5) * 2));
  };

  if (!show || !b) return null;
  const s = b.status;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={t("انتهى Pro")} className={`nova-sad ${closing ? "is-closing" : ""}`} onPointerMove={lean}>
      <SadRain />

      <div ref={tilt} className="absolute inset-0">
        <p aria-hidden dir="ltr" className="nova-sad-ghost">
          {"PRO".split("").map((c, i) => (
            <span key={i} className="nova-sad-letter" style={{ ["--i" as string]: i, ["--r" as string]: `${[-38, 22, 55][i]}deg`, ["--r0" as string]: `${[-6, 3, -4][i]}deg` }}>
              {c}
            </span>
          ))}
        </p>

        <div aria-hidden className="nova-mascot-wrap-sad">
          <ProMascot mode="sad" />
        </div>

        <div className="nova-scroll absolute inset-0 overflow-y-auto">
          <div className="relative mx-auto min-h-full max-w-xl px-6">
            <div className="absolute inset-x-6 top-[58%] flex flex-col items-center text-center">
              <h2 className="nova-pro-rise text-[clamp(1.6rem,5vw,2.3rem)] font-light tracking-tight" style={{ ["--d" as string]: "3.4s" }}>
                {t("انتهى Pro")}
              </h2>
              <p className="nova-pro-rise mt-3 max-w-sm text-[15px] font-light leading-relaxed text-white/60" style={{ ["--d" as string]: "3.65s" }}>
                {t("رجعت للباقة المجانية: {n} رصيد كل 4 ساعات و{m} صور بالرسالة. ما انحذف أي شي من بياناتك.", { n: s.dailyLimit, m: s.maxPhotos })}
              </p>
              <p className="nova-pro-rise mt-4 text-[13.5px] font-light text-white/45" style={{ ["--d" as string]: "3.95s" }}>
                {t("التاج؟ رجعناه للخزنة 👑💔")}
              </p>
              <div className="nova-pro-rise mb-10 mt-7 flex flex-wrap items-center justify-center gap-3" style={{ ["--d" as string]: "4.3s" }}>
                <Link href="/pricing" onClick={close} className="nova-cta px-9 py-3 text-[14.5px]">
                  {t("جدّد Pro")}
                </Link>
                <button type="button" onClick={close} className="nova-cta-ghost px-8 py-3 text-[14.5px]">
                  {t("كمّل مجاني")}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <p aria-hidden className="nova-pro-sub" style={{ ["--d" as string]: "0.5s", ["--len" as string]: "1.2s", bottom: "5vh" }}>
        {t("وكل شي حلو...")}
      </p>
      <p aria-hidden className="nova-pro-sub" style={{ ["--d" as string]: "1.7s", ["--len" as string]: "1.5s", bottom: "5vh" }}>
        {t("بيخلص.")}
      </p>

      <button type="button" onClick={close} className="nova-pro-skip absolute bottom-[max(1rem,env(safe-area-inset-bottom))] end-5 z-10 rounded-full px-3 py-1.5 text-[12px] font-light text-white/40 transition-colors hover:text-white/80">
        {t("تخطّي")}
      </button>
      <button type="button" onClick={toggleSound} aria-label={muted ? t("شغّل الصوت") : t("اكتم الصوت")} className="nova-pro-skip absolute bottom-[max(1rem,env(safe-area-inset-bottom))] start-5 z-10 grid size-8 place-items-center rounded-full text-white/40 transition-colors hover:text-white/80">
        {muted ? <VolumeX className="size-4" strokeWidth={1.6} aria-hidden /> : <Volume2 className="size-4" strokeWidth={1.6} aria-hidden />}
      </button>
    </div>,
    document.body,
  );
}
