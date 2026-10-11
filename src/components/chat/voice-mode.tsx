"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Mic, MicOff, PhoneOff, SkipForward } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { nextSpoken, speakable } from "@/lib/speech";
import { createVoice, openMic, type Mic as MicHandle, type VoiceKind } from "./voice-engine";

type Phase = "starting" | "listening" | "hearing" | "transcribing" | "thinking" | "speaking" | "muted" | "error";
type Lang = "auto" | "ar" | "en";
type Prefs = { lang: Lang; voice: VoiceKind };
export type VoiceLine = { id: string; role: string; text: string };

const KEY = "oplex:voice";
function loadPrefs(locale: "ar" | "en"): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Prefs> | null;
    return { lang: p?.lang === "ar" || p?.lang === "en" || p?.lang === "auto" ? p.lang : locale, voice: p?.voice === "m" ? "m" : "f" };
  } catch {
    return { lang: locale, voice: "f" };
  }
}

type Turn = { base: number; from: number; first: boolean; sawBusy: boolean; done: boolean; spoke: boolean };

/**
 * Voice mode: a hands-free conversation. It listens, understands where a sentence ends, sends it to the same assistant as the chat
 * (so memory, search, calendar and every tool work), and says the answer sentence by sentence while it is still being written.
 * Talking over it stops it at once. Everything said is also in the chat afterwards.
 */
export function VoiceMode({
  locale,
  messages,
  busy,
  failed,
  onSend,
  onStop,
  onClose,
}: {
  locale: "ar" | "en";
  messages: VoiceLine[];
  busy: boolean;
  failed: boolean;
  /** Sends what was said; false when it could not be sent (out of credits, paused). */
  onSend(text: string): boolean;
  onStop(): void;
  onClose(): void;
}) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>("starting");
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs(locale));
  const [heard, setHeard] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const orb = useRef<HTMLDivElement>(null);
  const phaseRef = useRef<Phase>("starting");
  const mic = useRef<MicHandle | null>(null);
  const voice = useRef<ReturnType<typeof createVoice> | null>(null);
  const turn = useRef<Turn | null>(null);
  const muted = useRef(false);
  const prefsRef = useRef(prefs);
  const live = useRef({ messages, busy, failed });
  const cb = useRef({ onSend, onStop, onClose });
  const alive = useRef(true);

  useEffect(() => {
    prefsRef.current = prefs;
    live.current = { messages, busy, failed };
    cb.current = { onSend, onStop, onClose };
  });
  const go = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };
  const say = (text: string) => {
    setNote(text);
    setTimeout(() => setNote((cur) => (cur === text ? null : cur)), 7000);
  };
  const level = (v: number) => orb.current?.style.setProperty("--lvl", String(Math.max(0, Math.min(1, v))));
  const language = () => (prefsRef.current.lang === "auto" ? locale : prefsRef.current.lang);

  /** The turn is over (answered, failed, or interrupted): back to listening. */
  const listenAgain = () => {
    turn.current = null;
    if (!alive.current) return;
    if (muted.current) {
      mic.current?.setMode("off");
      return go("muted");
    }
    mic.current?.setMode("listen");
    go("listening");
  };

  /** Hands the voice the sentences of the answer that are ready. Called whenever the chat changes. */
  const pump = () => {
    const tn = turn.current;
    const v = voice.current;
    if (!tn || !v) return;
    const { messages: ms, busy: b } = live.current;
    if (b) tn.sawBusy = true;
    const last = ms[ms.length - 1];
    const reply = ms.length > tn.base + 1 && last?.role === "assistant" ? last.text : "";
    const final = tn.sawBusy && !b;
    for (;;) {
      const n = nextSpoken(reply, tn.from, final, tn.first);
      if (!n) break;
      tn.from = n.next;
      const text = speakable(n.piece, language());
      if (!/[\p{L}\p{N}]/u.test(text)) continue;
      tn.first = false;
      tn.spoke = true;
      v.speak(text);
      if (!muted.current) mic.current?.setMode("speaking");
    }
    if (final) {
      tn.done = true;
      const failedTurn = live.current.failed && !tn.spoke;
      if (!v.busy() || !tn.spoke)
        setTimeout(() => {
          if (failedTurn) say(t("صار خطأ، جرّب كمان مرة."));
          if (turn.current === tn) listenAgain();
        }, 0);
    }
  };
  useEffect(pump, [messages, busy, failed]); // eslint-disable-line react-hooks/exhaustive-deps

  /** What was said → text → the assistant. */
  async function understand(audio: Blob) {
    mic.current?.setMode("off");
    go("transcribing");
    let text = "";
    try {
      const f = new FormData();
      f.append("file", audio, "voice.wav");
      f.append("voice", "1");
      if (prefsRef.current.lang !== "auto") f.append("lang", prefsRef.current.lang);
      const r = await fetch("/api/transcribe", { method: "POST", body: f });
      if (r.status === 429) say(t("وصلت لحد الكلام الصوتي لليوم. كمّل كتابة."));
      else if (!r.ok) say(t("ما قدرت أسمعك، جرّب كمان مرة."));
      else text = String(((await r.json()) as { text?: string }).text ?? "").trim();
    } catch {
      say(t("ما قدرت أسمعك، جرّب كمان مرة."));
    }
    if (!alive.current) return;
    if (!text) return listenAgain();
    setHeard(text);
    turn.current = { base: live.current.messages.length, from: 0, first: true, sawBusy: false, done: false, spoke: false };
    if (!cb.current.onSend(text)) {
      say(t("ما قدرت أبعت الرسالة (الرصيد أو الصيانة). جرّب بعد شوي."));
      return listenAgain();
    }
    go("thinking");
  }

  /** Stop talking now (the person spoke over it, or pressed the button). */
  const interrupt = (hearing: boolean) => {
    voice.current?.stop();
    if (live.current.busy) cb.current.onStop();
    turn.current = null;
    if (hearing) {
      mic.current?.setMode("listen");
      go("hearing");
    } else listenAgain();
  };

  useEffect(() => {
    alive.current = true;
    let wake: { release(): Promise<void> } | null = null;
    void (navigator as unknown as { wakeLock?: { request(k: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock?.request("screen").then((w) => (wake = w), () => undefined);
    const v = createVoice({
      voice: () => prefsRef.current.voice,
      onLevel: (l) => phaseRef.current === "speaking" && level(l),
      onIdle: () => {
        if (turn.current?.done) listenAgain();
        else if (!muted.current && phaseRef.current === "speaking") go("thinking");
      },
      onFallback: () => say(t("الصوت العصبي مش مفعّل بعد — بستخدم صوت متصفحك.")),
      onPlay: () => phaseRef.current !== "hearing" && phaseRef.current !== "listening" && go("speaking"),
    });
    voice.current = v;
    openMic({
      onSpeechStart: () => phaseRef.current === "listening" && go("hearing"),
      onUtterance: (audio) => void understand(audio),
      onBargeIn: () => interrupt(true),
      onLevel: (l) => (phaseRef.current === "listening" || phaseRef.current === "hearing") && level(l * 7),
    }).then(
      (m) => {
        if (!alive.current) return m.stop();
        mic.current = m;
        listenAgain();
      },
      () => go("error"),
    );
    return () => {
      alive.current = false;
      mic.current?.stop();
      v.close();
      voice.current = null;
      mic.current = null;
      void wake?.release();
      if (live.current.busy) cb.current.onStop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && cb.current.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const setPref = (p: Partial<Prefs>) => {
    const next = { ...prefsRef.current, ...p };
    prefsRef.current = next;
    setPrefs(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* private mode: it resets next time */
    }
  };

  const toggleMute = () => {
    muted.current = !muted.current;
    if (muted.current) {
      mic.current?.setMode("off");
      go("muted");
    } else if (voice.current?.busy()) {
      mic.current?.setMode("speaking");
      go("speaking");
    } else if (turn.current) go("thinking");
    else listenAgain();
  };

  const last = messages[messages.length - 1];
  const reply = turn.current && messages.length > turn.current.base + 1 && last?.role === "assistant" ? speakable(last.text, language()) : "";
  const caption = reply ? reply.slice(-280) : "";

  const label: Record<Phase, string> = {
    starting: t("عم بجهّز الميكروفون…"),
    listening: t("احكي، أنا سامعك"),
    hearing: t("عم بسمعك…"),
    transcribing: t("عم أفهم كلامك…"),
    thinking: t("عم بفكّر…"),
    speaking: t("عم بحكي — احكي بأي وقت لتقاطعني"),
    muted: t("الميكروفون مكتوم"),
    error: t("ما قدرت أوصل للميكروفون. اسمح للموقع باستخدامه من إعدادات المتصفح وجرّب كمان مرة."),
  };
  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-[12.5px] font-light transition-colors ${on ? "border-accent/50 bg-accent/15 text-foreground" : "border-line text-muted hover:border-line-strong hover:text-foreground"}`;

  // In the body, not inside the page: the page's own animations would make «fixed» mean «inside this column».
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={t("الوضع الصوتي")} className="nova-fade fixed inset-0 z-[80] flex flex-col bg-background" data-phase={phase}>
      <div className="flex flex-col items-center gap-3 px-4 pt-[max(env(safe-area-inset-top),14px)]">
        <p className="text-[13px] font-light tracking-[0.2em] text-muted">{t("الوضع الصوتي")}</p>
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {(["auto", "ar", "en"] as const).map((l) => (
            <button key={l} type="button" onClick={() => setPref({ lang: l })} aria-pressed={prefs.lang === l} className={chip(prefs.lang === l)}>
              {l === "auto" ? t("تلقائي") : l === "ar" ? "عربي" : "English"}
            </button>
          ))}
          <span className="mx-1 h-4 w-px bg-line" aria-hidden />
          {(["f", "m"] as const).map((x) => (
            <button key={x} type="button" onClick={() => setPref({ voice: x })} aria-pressed={prefs.voice === x} className={chip(prefs.voice === x)}>
              {x === "f" ? t("صوت امرأة") : t("صوت رجل")}
            </button>
          ))}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-7 px-6">
        <button type="button" onClick={() => (phase === "hearing" ? mic.current?.flush() : phase === "speaking" || phase === "thinking" ? interrupt(false) : undefined)} aria-label={t("قاطعه")} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
          <div ref={orb} className="oplex-orb" data-phase={phase} aria-hidden>
            <i className="halo" />
            <i className="ring" />
            <i className="core" />
          </div>
        </button>

        <div className="flex min-h-[9.5rem] w-full max-w-xl flex-col items-center gap-3 text-center" aria-live="polite">
          <p className={`text-[15px] font-light ${phase === "error" ? "text-danger" : "text-muted"}`}>{label[phase]}</p>
          {heard && phase !== "error" && <p className="line-clamp-2 text-[14px] font-light text-faint">«{heard}»</p>}
          {caption && <p className="line-clamp-5 text-[18px] font-light leading-8">{caption}</p>}
          {note && <p className="text-[12.5px] font-light text-faint">{note}</p>}
        </div>
      </div>

      <div className="flex items-center justify-center gap-5 pb-[max(env(safe-area-inset-bottom),22px)] pt-3">
        <button type="button" onClick={toggleMute} disabled={phase === "error" || phase === "starting"} aria-pressed={phase === "muted"} aria-label={phase === "muted" ? t("إلغاء الكتم") : t("كتم الميكروفون")} title={phase === "muted" ? t("إلغاء الكتم") : t("كتم الميكروفون")} className={`grid size-14 place-items-center rounded-full border transition-colors disabled:opacity-30 ${phase === "muted" ? "border-accent/50 bg-accent/15 text-accent" : "border-line-strong text-muted hover:text-foreground"}`}>
          {phase === "muted" ? <MicOff className="size-5" strokeWidth={1.6} aria-hidden /> : <Mic className="size-5" strokeWidth={1.6} aria-hidden />}
        </button>
        <button type="button" onClick={onClose} aria-label={t("إنهاء")} title={t("إنهاء (Esc)")} className="grid size-16 place-items-center rounded-full bg-danger text-[#2a0f0b] transition-transform hover:scale-105">
          <PhoneOff className="size-6" strokeWidth={1.8} aria-hidden />
        </button>
        <button type="button" onClick={() => interrupt(false)} disabled={phase !== "speaking" && phase !== "thinking"} aria-label={t("قاطعه")} title={t("قاطعه")} className="grid size-14 place-items-center rounded-full border border-line-strong text-muted transition-colors hover:text-foreground disabled:opacity-30">
          <SkipForward className="size-5" strokeWidth={1.6} aria-hidden />
        </button>
      </div>
    </div>,
    document.body,
  );
}
