"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Activity, ImageIcon, Rocket, Volume2, VolumeX, Zap } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { refreshBilling, useBilling } from "./billing-client";
import { playProIntro } from "./pro-sound";
import { ProMascot } from "./pro-mascot";
import { ProStage } from "./pro-stage";

const SOUND_KEY = "nova:sound";
const soundOff = () => {
  try {
    return typeof window !== "undefined" && localStorage.getItem(SOUND_KEY) === "off";
  } catch {
    return false;
  }
};

/** Counts from 0 to `to` once, starting after `delay` seconds. */
function CountUp({ to, delay }: { to: number; delay: number }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now() + delay * 1000;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / 1500));
      setN(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, delay]);
  return <span className="tabular-nums">{n}</span>;
}

/**
 * The first time someone enters the chat as Pro: a short film (the schedule is in pro-timeline.ts). An orb charges, a warp tunnel
 * opens, lightning strikes, a flash shakes the screen and bursts into particles that build the word PRO; three rings of light
 * orbit it while the screen leans toward the pointer; then what they now have rises line by line. With a synthesized soundtrack
 * (when the browser allows sound; the speaker button mutes it for good). It shows once per Pro period — the server remembers that
 * it was seen — and can be skipped at any time.
 */
export function ProIntro() {
  const t = useT();
  const b = useBilling();
  const [closing, setClosing] = useState(false);
  const [gone, setGone] = useState(false);
  const [muted, setMuted] = useState(soundOff);
  const title = useRef<HTMLHeadingElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const tilt = useRef<HTMLDivElement>(null);
  const stopSound = useRef<(() => void) | null>(null);
  const show = Boolean(b?.status.proIntro) && !gone;

  const close = () => {
    if (closing) return;
    setClosing(true);
    stopSound.current?.();
    void fetch("/api/billing/intro-seen", { method: "POST" })
      .catch(() => undefined)
      .finally(() => refreshBilling());
    setTimeout(() => setGone(true), 620);
  };

  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    const focus = setTimeout(() => start.current?.focus(), 7000);
    let alive = true;
    // On a phone that can: a short buzz with the charge and a heavy one with the flash (Android; iPhones ignore it).
    const buzz: ReturnType<typeof setTimeout>[] = [];
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches && "vibrate" in navigator) {
      buzz.push(setTimeout(() => navigator.vibrate([18, 30, 18, 30, 24]), 1700), setTimeout(() => navigator.vibrate([90, 40, 160]), 2600), setTimeout(() => navigator.vibrate(30), 4600));
    }
    if (!soundOff() && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      void playProIntro().then((stop) => {
        if (alive) stopSound.current = stop;
        else stop();
      });
    }
    return () => {
      alive = false;
      window.removeEventListener("keydown", onKey);
      clearTimeout(focus);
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
      /* private mode: it just asks again next time */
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
  const perks = [
    { icon: Zap, count: s.dailyLimit },
    { icon: ImageIcon, text: t("حتى {n} صورة بالرسالة", { n: s.maxPhotos }) },
    { icon: Activity, text: t("تتبّع الخطوات والحركة بالخلفية") },
    { icon: Rocket, text: t("أولوية بالردود") },
  ];

  // In the body, not inside the chat: an ancestor with an animation would shrink `position: fixed` to its own box.
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Pro" className={`nova-pro ${closing ? "is-closing" : ""}`} onPointerMove={lean}>
      <div className="nova-pro-stage">
        <div aria-hidden className="nova-pro-aurora" style={{ left: "-10%", top: "-8%", width: "60vmax", height: "60vmax", background: "radial-gradient(circle, rgb(52 80 235 / 0.5), transparent 65%)" }} />
        <div aria-hidden className="nova-pro-aurora" style={{ right: "-14%", bottom: "-18%", width: "70vmax", height: "70vmax", background: "radial-gradient(circle, rgb(91 124 255 / 0.32), transparent 65%)", animationDelay: "5s" }} />
        <div aria-hidden className="nova-pro-rays" />
        <ProStage target={title} />
        <div aria-hidden className="nova-pro-flare" />
        <div aria-hidden className="nova-pro-flash" />

        <div ref={tilt} className="nova-pro-tilt">
          <div aria-hidden className="nova-mascot-wrap-charge">
            <ProMascot mode="charge" />
          </div>
          <div className="nova-scroll absolute inset-0 overflow-y-auto">
            <div className="relative mx-auto min-h-full max-w-2xl px-6">
              <div className="absolute inset-x-6 top-[var(--cy)] -translate-y-1/2 text-center">
                <div aria-hidden className="nova-mascot-wrap-final">
                  <ProMascot mode="final" />
                </div>
                <p className="nova-pro-rise mb-3 text-[13px] font-medium tracking-[0.5em] text-white/70" style={{ ["--d" as string]: "5s" }}>
                  {t("أهلاً فيك")}
                </p>
                <h2 ref={title} dir="ltr" aria-label="PRO" className="nova-pro-title text-[clamp(4.5rem,21vw,8.5rem)] font-extralight leading-none tracking-[0.12em]">
                  {"PRO".split("").map((c, i) => (
                    <span key={i} aria-hidden className="nova-pro-letter" style={{ ["--i" as string]: i }}>
                      {c}
                    </span>
                  ))}
                </h2>
              </div>

              <div className="absolute inset-x-6 top-[var(--cy)] flex flex-col items-center pt-[clamp(5rem,12vw,6.5rem)] text-center">
                <p className="nova-pro-rise max-w-sm text-[16px] font-light leading-relaxed text-white/60" style={{ ["--d" as string]: "5.2s" }}>
                  {t("فتحت كل المميزات. هاي بداية تانية مع Oplex.")}
                </p>

                <ul className="mt-7 grid w-full gap-2.5 text-start sm:grid-cols-2">
                  {perks.map((p, i) => (
                    <li key={i} className="nova-pro-rise nova-pro-card flex items-center gap-3.5 rounded-2xl border border-white/10 bg-white/[0.045] px-4 py-3 backdrop-blur-md" style={{ ["--d" as string]: `${5.5 + i * 0.22}s` }}>
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white/10 text-white" aria-hidden>
                        <p.icon className="size-[17px]" strokeWidth={1.6} />
                      </span>
                      <span className="text-[14.5px] font-light leading-snug">
                        {"count" in p ? (
                          <>
                            <CountUp to={p.count!} delay={5.7} /> {t("رصيد كل 4 ساعات")}
                          </>
                        ) : (
                          p.text
                        )}
                      </span>
                    </li>
                  ))}
                </ul>

                <p className="nova-pro-rise mt-6 text-[13.5px] font-light text-white/55" style={{ ["--d" as string]: "6.3s" }}>
                  {t("مبروك! صرت رسمياً من الناس المهمة 😎")}
                </p>

                <button ref={start} type="button" onClick={close} className="nova-cta nova-pro-rise mb-10 mt-5 px-14 py-3.5 text-[15px]" style={{ ["--d" as string]: "6.9s" }}>
                  {t("يلا نبلّش")}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div aria-hidden className="nova-pro-vignette" />
      <div aria-hidden className="nova-pro-grain" />
      <div aria-hidden className="nova-pro-bar top" />
      <div aria-hidden className="nova-pro-bar bottom" />
      {/* trailer captions, in the lower bar: «In a world…» */}
      <p aria-hidden className="nova-pro-sub" style={{ ["--d" as string]: "0.45s", ["--len" as string]: "1.15s" }}>
        {t("في عالم... كل رسالة فيه بحسابها.")}
      </p>
      <p aria-hidden className="nova-pro-sub" style={{ ["--d" as string]: "1.55s", ["--len" as string]: "1.1s" }}>
        {t("ورصيد المجاني... بيخلص قبل الغدا.")}
      </p>
      <p aria-hidden className="nova-pro-sub" style={{ ["--d" as string]: "2.2s", ["--len" as string]: "0.45s" }}>
        {t("لحد ما...")}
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
