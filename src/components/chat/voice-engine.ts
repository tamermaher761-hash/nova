import { isMostlyArabic } from "@/lib/speech";
import { wav } from "./video";

/**
 * The two halves of voice mode that live in the browser:
 *  • openMic — listens through the microphone, finds where a sentence starts and ends (voice-activity detection, with a noise
 *    floor that adapts to the room), and hands over each sentence as a 16 kHz WAV. While the assistant is talking it can tell when
 *    the person starts talking over it (barge-in) without hearing its own voice as an interruption.
 *  • createVoice — says pieces of text one after another: a neural voice from /api/speak (the next pieces are fetched while the
 *    current one plays, so there is no gap) or, when that is not available, the best voice the browser has.
 */

export type MicMode = "listen" | "speaking" | "off";
export type Mic = {
  setMode(m: MicMode): void;
  /** Finish the sentence now instead of waiting for the silence. */
  flush(): void;
  stop(): void;
};

const TARGET_RATE = 16_000;
const END_SILENCE_SHORT = 1.35; // seconds of quiet that end a short sentence: people pause to think, and cutting them off loses words
const END_SILENCE = 1.1; // … and a long one
const MIN_SPEECH = 0.25; // shorter than this is a cough or a click
const MAX_UTTERANCE = 45; // seconds
const BARGE_IN = 0.42; // seconds of voice over the assistant before it stops talking
const PREROLL_BLOCKS = 14; // ≈ 0.6 s kept from before the voice was noticed, so the first word is not cut

const rms = (a: Float32Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  return Math.sqrt(s / a.length);
};

function resample(input: Float32Array, from: number): Float32Array {
  if (from === TARGET_RATE) return input;
  const n = Math.floor((input.length * TARGET_RATE) / from);
  const out = new Float32Array(n);
  const ratio = from / TARGET_RATE;
  for (let i = 0; i < n; i++) {
    const x = i * ratio;
    const i0 = Math.floor(x);
    const f = x - i0;
    out[i] = input[i0] * (1 - f) + (input[Math.min(i0 + 1, input.length - 1)] ?? 0) * f;
  }
  return out;
}

export async function openMic(h: {
  onSpeechStart(): void;
  onUtterance(audio: Blob, seconds: number): void;
  onBargeIn(): void;
  onLevel(rms: number): void;
}): Promise<Mic> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(2048, 1, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0; // the processor must be connected to run, but nothing of the microphone goes to the speakers
  src.connect(proc);
  proc.connect(mute);
  mute.connect(ctx.destination);

  let mode: MicMode = "off";
  let floor = 0.008; // the room's own noise
  let run = 0; // seconds in a row above the threshold
  let phase: "idle" | "candidate" | "capturing" = "idle";
  let pre: Float32Array[] = [];
  let chunks: Float32Array[] = [];
  let capturedFor = 0; // seconds since the sentence began
  let quietFor = 0;
  let voicedFor = 0; // seconds of actual voice in the sentence
  let committed = false; // a candidate over the assistant's voice that has become a real interruption

  const reset = () => {
    phase = "idle";
    chunks = [];
    pre = [];
    run = 0;
    capturedFor = 0;
    quietFor = 0;
    voicedFor = 0;
    committed = false;
  };
  const finish = () => {
    const total = chunks.reduce((n, c) => n + c.length, 0);
    const all = new Float32Array(total);
    let o = 0;
    for (const c of chunks) {
      all.set(c, o);
      o += c.length;
    }
    const seconds = voicedFor;
    reset();
    if (seconds < MIN_SPEECH) return;
    // a quiet microphone is lifted to a normal level: the recognizer misses words it can barely hear
    let peak = 0;
    for (let i = 0; i < all.length; i++) peak = Math.max(peak, Math.abs(all[i]));
    const gain = peak > 0.004 ? Math.min(8, 0.9 / peak) : 1;
    if (gain > 1.2) for (let i = 0; i < all.length; i++) all[i] *= gain;
    h.onUtterance(wav(resample(all, ctx.sampleRate)), seconds);
  };

  proc.onaudioprocess = (e) => {
    const block = new Float32Array(e.inputBuffer.getChannelData(0)); // copy: the browser reuses its buffer
    const dt = block.length / ctx.sampleRate;
    const level = rms(block);
    h.onLevel(level);
    if (mode === "off") return;

    floor = level < floor ? floor * 0.8 + level * 0.2 : floor * 0.996 + level * 0.004; // falls quickly, rises slowly
    const threshold = mode === "speaking" ? Math.max(0.05, floor * 5.5) : Math.max(0.014, floor * 2.8);
    const voiced = level > threshold;

    if (phase === "idle") {
      pre.push(block);
      if (pre.length > PREROLL_BLOCKS) pre.shift();
      run = voiced ? run + dt : 0;
      if (run >= dt * 2) {
        phase = mode === "speaking" ? "candidate" : "capturing";
        chunks = [...pre];
        pre = [];
        capturedFor = chunks.length * dt;
        quietFor = 0;
        voicedFor = run;
        if (phase === "capturing") h.onSpeechStart();
      }
      return;
    }

    chunks.push(block);
    capturedFor += dt;
    if (voiced) {
      quietFor = 0;
      voicedFor += dt;
    } else quietFor += dt;

    if (phase === "candidate") {
      if (voicedFor >= BARGE_IN && !committed) {
        committed = true;
        phase = "capturing";
        h.onBargeIn();
      } else if (quietFor > 0.3) reset(); // it was a noise over the assistant's voice, not a person
      return;
    }
    if (quietFor >= (voicedFor < 1.5 ? END_SILENCE_SHORT : END_SILENCE) || capturedFor >= MAX_UTTERANCE) finish();
  };

  return {
    setMode(m) {
      if (m === mode) return;
      // going to «speaking» while a sentence is half-said would cut it: keep what is being captured
      if (m === "off") reset();
      if (m === "listen" && phase === "candidate") reset();
      mode = m;
    },
    flush() {
      if (phase === "capturing") finish();
    },
    stop() {
      proc.onaudioprocess = null;
      try {
        src.disconnect();
        proc.disconnect();
        mute.disconnect();
      } catch {
        /* already disconnected */
      }
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => undefined);
    },
  };
}

// ───────────────────────────── the voice ─────────────────────────────

export type VoiceKind = "f" | "m";
type Item = { text: string; audio: Promise<AudioBuffer | null> };

/** The nicest voice the browser has for a language: neural / online ones first. */
function browserVoice(lang: "ar" | "en"): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis?.getVoices?.() ?? [];
  const mine = voices.filter((v) => v.lang.toLowerCase().startsWith(lang));
  const rank = (v: SpeechSynthesisVoice) => (/natural|neural|online/i.test(v.name) ? 0 : /google/i.test(v.name) ? 1 : v.localService ? 3 : 2) + (lang === "ar" && /ar-(jo|sy|lb|ps)/i.test(v.lang) ? -0.5 : 0);
  return mine.sort((a, b) => rank(a) - rank(b))[0];
}

export function createVoice(h: {
  voice: () => VoiceKind;
  onLevel(level: number): void;
  onIdle(): void;
  /** A piece starts being said. */
  onPlay(): void;
  /** The neural voice is not available (not set up, or refused): the browser's voice is used instead. */
  onFallback(): void;
}) {
  let ctx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  const sources = new Set<AudioBufferSourceNode>();
  let scheduleEnd = 0; // on the audio clock: when everything scheduled so far has been said
  let gen = 0; // bumped by stop(): everything started before is dropped
  let queue: Item[] = [];
  let running = false;
  let nativePending = 0;
  let neural = true; // false once the server says it has no voice for us
  let announced = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let pulse: ReturnType<typeof setInterval> | null = null;
  let controller = new AbortController();

  const audio = () => {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AC();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.connect(ctx.destination);
    }
    return ctx;
  };

  async function fetchPiece(text: string, signal: AbortSignal): Promise<AudioBuffer | null> {
    if (!neural) return null;
    try {
      const r = await fetch("/api/speak", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, voice: h.voice() }), signal });
      if (!r.ok) {
        if (r.status !== 429 && r.status !== 502) neural = false; // not set up / refused: stop asking
        if (!announced) {
          announced = true;
          h.onFallback();
        }
        return null;
      }
      return await audio().decodeAudioData(await r.arrayBuffer());
    } catch {
      return null;
    }
  }

  /** The part of a clip that is actually voice: the synthesizer pads each piece with silence, which would sound like a gap between sentences. */
  function voiced(b: AudioBuffer): { offset: number; length: number } {
    const d = b.getChannelData(0);
    let a = 0;
    let z = d.length - 1;
    while (a < z && Math.abs(d[a]) < 0.012) a++;
    while (z > a && Math.abs(d[z]) < 0.012) z--;
    const pad = Math.round(b.sampleRate * 0.02);
    const from = Math.max(0, a - pad);
    const to = Math.min(d.length, z + pad);
    return to - from < b.sampleRate * 0.1 ? { offset: 0, length: b.duration } : { offset: from / b.sampleRate, length: (to - from) / b.sampleRate };
  }

  const watch = () => {
    if (timer || !analyser) return;
    const buf = new Float32Array(analyser.fftSize);
    timer = setInterval(() => {
      analyser?.getFloatTimeDomainData(buf);
      h.onLevel(Math.min(1, rms(buf) * 4));
    }, 45);
  };
  const unwatch = () => {
    if (timer) clearInterval(timer);
    if (pulse) clearInterval(pulse);
    timer = pulse = null;
    h.onLevel(0);
  };
  const settle = () => {
    if (running || queue.length || sources.size || nativePending) return;
    unwatch();
    h.onIdle();
  };

  const nativeUtterance = (text: string, onEnd: () => void) => {
    const synth = window.speechSynthesis;
    if (!synth) return onEnd();
    const arabic = isMostlyArabic(text);
    const u = new SpeechSynthesisUtterance(text);
    u.lang = arabic ? "ar-JO" : "en-US";
    u.rate = 1.02;
    const v = browserVoice(arabic ? "ar" : "en");
    if (v) u.voice = v;
    u.onend = u.onerror = onEnd;
    h.onPlay();
    if (!pulse) pulse = setInterval(() => h.onLevel(0.25 + 0.2 * Math.abs(Math.sin(Date.now() / 140))), 60);
    synth.speak(u); // the browser queues them itself: no gap between sentences
  };

  async function run() {
    if (running) return;
    running = true;
    const mine = gen;
    while (queue.length && mine === gen) {
      const item = queue.shift()!;
      const buffer = await item.audio;
      if (mine !== gen) return;
      const c = audio();
      if (buffer) {
        if (c.state === "suspended") await c.resume().catch(() => undefined);
        const { offset, length } = voiced(buffer);
        const at = Math.max(c.currentTime + 0.03, scheduleEnd - 0.01); // right behind the previous piece
        const s = c.createBufferSource();
        s.buffer = buffer;
        s.connect(analyser!);
        sources.add(s);
        s.onended = () => {
          sources.delete(s);
          if (mine === gen) settle();
        };
        scheduleEnd = at + length;
        watch();
        h.onPlay();
        s.start(at, offset, length);
      } else {
        // a piece the neural voice could not do: the browser's voice says it, after what is already playing
        const wait = Math.max(0, scheduleEnd - c.currentTime);
        if (wait > 0) await new Promise((r) => setTimeout(r, wait * 1000));
        if (mine !== gen) return;
        nativePending++;
        nativeUtterance(item.text, () => {
          if (mine !== gen) return;
          nativePending = Math.max(0, nativePending - 1);
          settle();
        });
      }
    }
    if (mine !== gen) return; // stop() was called: it already reset everything
    running = false;
    settle();
  }

  return {
    /** Add a piece to the end of what is being said. It starts fetching right away. */
    speak(text: string) {
      if (!neural && !queue.length && !running) {
        const mine = gen;
        nativePending++;
        return nativeUtterance(text, () => {
          if (mine !== gen) return;
          nativePending = Math.max(0, nativePending - 1);
          settle();
        });
      }
      queue.push({ text, audio: fetchPiece(text, controller.signal) });
      void run();
    },
    /** Silence, now. Anything queued is dropped. */
    stop() {
      gen++;
      queue = [];
      controller.abort();
      controller = new AbortController();
      for (const s of sources) {
        s.onended = null;
        try {
          s.stop();
        } catch {
          /* already ended */
        }
      }
      sources.clear();
      scheduleEnd = 0;
      window.speechSynthesis?.cancel();
      nativePending = 0;
      running = false;
      unwatch();
    },
    busy: () => running || queue.length > 0 || sources.size > 0 || nativePending > 0,
    close() {
      this.stop();
      void ctx?.close().catch(() => undefined);
      ctx = null;
    },
  };
}
