/**
 * Videos, the way Oplex «watches» them. Nothing of the video itself is uploaded: the browser picks a few frames spread evenly over it
 * (they are sent like photos and read by the vision model), and — when the video has sound — turns the first minutes of the audio into
 * small 16 kHz WAV pieces that the server turns into text. So the AI gets: what is on screen over time + what is said.
 */
export const MAX_VIDEO_FRAMES = 8;
const SEEK_TIMEOUT = 7000;

export type VideoFrame = { blob: Blob; at: number };

export const isVideo = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|m4v|webm|mkv|3gp)$/i.test(f.name);

/** About one frame per few seconds, 3–8, never more than `room`. */
export const frameCountFor = (duration: number, room: number) => Math.max(1, Math.min(room, MAX_VIDEO_FRAMES, Math.round(duration / 4) + 2));

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function openVideo(file: File): Promise<{ video: HTMLVideoElement; url: string; duration: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    const fail = () => {
      URL.revokeObjectURL(url);
      reject(new Error("unsupported"));
    };
    const timer = setTimeout(fail, 12_000);
    video.onerror = () => {
      clearTimeout(timer);
      fail();
    };
    video.onloadedmetadata = async () => {
      clearTimeout(timer);
      let duration = video.duration;
      if (!Number.isFinite(duration)) {
        // recorded webm files don't know their length: seeking far makes the browser find the end
        video.currentTime = 1e9;
        await new Promise((r) => setTimeout(r, 400));
        duration = video.duration;
        video.currentTime = 0;
      }
      if (!Number.isFinite(duration) || duration <= 0 || !video.videoWidth) return fail();
      resolve({ video, url, duration });
    };
    video.src = url;
  });
}

function seek(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("seek")), SEEK_TIMEOUT);
    video.onseeked = () => {
      clearTimeout(timer);
      // give the decoder a beat to have the new frame ready (a timer, not requestAnimationFrame: that never fires in a hidden tab)
      setTimeout(resolve, 40);
    };
    video.currentTime = t;
  });
}

/** Frames spread evenly over the video (the middle of each equal part, so a black first frame or a fade-out is skipped). */
export async function readVideoFrames(file: File, room: number, maxEdge = 1280): Promise<{ frames: VideoFrame[]; duration: number }> {
  const { video, url, duration } = await openVideo(file);
  try {
    const n = frameCountFor(duration, room);
    const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.max(1, Math.round(video.videoWidth * scale));
    const h = Math.max(1, Math.round(video.videoHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext("2d");
    if (!g) throw new Error("no canvas");
    const frames: VideoFrame[] = [];
    for (let i = 0; i < n; i++) {
      const at = (duration * (i + 0.5)) / n;
      await seek(video, at);
      g.drawImage(video, 0, 0, w, h);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
      if (blob) frames.push({ blob, at });
    }
    if (!frames.length) throw new Error("no frames");
    return { frames, duration };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

// —— sound ——

const SAMPLE_RATE = 16_000;
const PIECE_SECONDS = 90; // 90 s of 16-bit mono at 16 kHz ≈ 2.9 MB: under the 4.5 MB request limit of a serverless host
const MAX_AUDIO_SECONDS = 360;
const MAX_AUDIO_FILE = 100 * 1024 * 1024; // decoding needs the whole file in memory

export function wav(samples: Float32Array): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, SAMPLE_RATE, true);
  v.setUint32(28, SAMPLE_RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  return new Blob([buf], { type: "audio/wav" });
}

/** The first minutes of a video's sound as mono 16 kHz WAV pieces; null when there is no usable sound (or the file is too big to decode here). */
export async function audioPieces(file: File, duration: number): Promise<Blob[] | null> {
  if (file.size > MAX_AUDIO_FILE || duration > 20 * 60) return null;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx || typeof OfflineAudioContext === "undefined") return null;
  const ctx = new Ctx();
  try {
    const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
    const seconds = Math.min(decoded.duration, MAX_AUDIO_SECONDS);
    const off = new OfflineAudioContext(1, Math.ceil(seconds * SAMPLE_RATE), SAMPLE_RATE);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    const mono = (await off.startRendering()).getChannelData(0);
    const pieces: Blob[] = [];
    for (let at = 0; at < mono.length; at += PIECE_SECONDS * SAMPLE_RATE) {
      const part = mono.subarray(at, at + PIECE_SECONDS * SAMPLE_RATE);
      let sum = 0;
      for (let i = 0; i < part.length; i += 8) sum += part[i] * part[i];
      if (Math.sqrt(sum / (part.length / 8)) < 0.004) continue; // silence: speech models make up words out of it
      pieces.push(wav(part));
    }
    return pieces.length ? pieces : null;
  } catch {
    return null; // no sound track, or a format this browser can't decode
  } finally {
    void ctx.close();
  }
}

/** Speech → text for each piece, in order (a piece that fails is skipped). Returns "" when nothing was said / not supported. */
export async function transcribePieces(pieces: Blob[]): Promise<string> {
  const out: string[] = [];
  for (const [i, p] of pieces.entries()) {
    try {
      const form = new FormData();
      form.append("file", p, "audio.wav");
      const r = await fetch("/api/transcribe", { method: "POST", body: form });
      if (r.status === 501 || r.status === 429 || r.status === 403) break; // not supported here / limited: don't keep trying
      if (!r.ok) continue;
      const { text } = (await r.json()) as { text?: string };
      if (text?.trim()) out.push(pieces.length > 1 ? `[${mmss(i * PIECE_SECONDS)}] ${text.trim()}` : text.trim());
    } catch {
      /* skip this piece */
    }
  }
  return out.join("\n");
}
