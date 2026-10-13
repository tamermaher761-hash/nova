"use client";

import { WHERE_AM_I, sendLocationNow } from "@/components/companion/location-sync";
import { Thinking } from "./thinking";
import { markStyle, useAssistantName } from "@/lib/assistant-name";
import { useChat } from "@ai-sdk/react";
import { useRouter } from "next/navigation";
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from "ai";
import { ArrowDown, ArrowUp, AudioLines, Camera, Ghost, ImagePlus, Mic, Square, Video, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent, type FormEvent, type KeyboardEvent } from "react";
import { ToolPart } from "./tool-part";
import { TypedMarkdown } from "./typed-markdown";
import { MAX_PHOTOS, edgeFor, shrinkImage, uploadFailure, uploadImage } from "./images";
import { audioPieces, isVideo, mmss, readVideoFrames, transcribePieces } from "./video";
import { ModeChips, type PickedMode } from "./mode-chips";
import { ModelPicker, useChatModel } from "./model-picker";
import { VoiceMode } from "./voice-mode";
import { MessageActions, QuickReplies, quickRepliesFor } from "./message-actions";
import { speakable } from "@/lib/speech";
import { splitSuggestions, withoutSuggestions } from "@/lib/suggestions";
import { refreshChats } from "./chat-list";
import { QuotaNotice, parseQuotaError } from "@/components/billing/quota-notice";
import { refreshBilling, useBilling } from "@/components/billing/billing-client";
import { MaintenanceLock } from "@/components/shell/maintenance-lock";
import { refreshSiteNotice, useSiteNotice } from "@/components/shell/site-notice";
import { CreditsLock } from "@/components/billing/credits-lock";
import { detectStudy } from "@/server/ai/context-select";
import { useLocale, useT } from "@/lib/i18n/client";
import { formatLocale, type Locale } from "@/lib/i18n/locales";
import { Arrow } from "@/components/shell/arrow";

type SpeechRec = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null };
const getRecognition = (): (new () => SpeechRec) | null => {
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
const subscribeNever = () => () => {};
const atOf = (m: UIMessage) => (m.metadata as { at?: string } | undefined)?.at;
const nowMeta = () => ({ at: new Date().toISOString() });
const timeLabel = (iso: string | undefined, loc: string) => (iso ? new Date(iso).toLocaleTimeString(formatLocale(loc as Locale), { hour: "numeric", minute: "2-digit", hour12: true }) : "");
const dayKey = (iso: string) => new Date(iso).toDateString();
const dayLabel = (iso: string, today: Date, loc: string, t: (s: string) => string) => {
  const d = new Date(iso);
  const diff = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  if (diff === 0) return t("اليوم");
  if (diff === 1) return t("أمس");
  return d.toLocaleDateString(formatLocale(loc as Locale), { weekday: "long", day: "numeric", month: "long" });
};
const rawTextOfMessage = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n").trim();
/** What is shown, copied and read aloud: the follow-up suggestions line is not part of it. */
const textOfMessage = (m: UIMessage) => (m.role === "assistant" ? withoutSuggestions(rawTextOfMessage(m)) : rawTextOfMessage(m));

type Attachment = { key: string; preview: string; mediaType: string; url?: string; failed?: boolean; /** a frame of the attached video: its time, and the video's length (seconds) */ at?: number; of?: number };
const uploadId = (url: string) => /\/api\/uploads\/([a-f0-9]{24})$/.exec(url)?.[1];

/** Type "/" to pick a ready-made start — no tokens, no waiting. */
const COMMANDS = [
  { cmd: "حل", hint: "حلّ مسألة مع الشرح", text: "حلّ لي هالمسألة مع الشرح خطوة بخطوة: " },
  { cmd: "اشرح", hint: "اشرح كأنك أستاذ", text: "اشرحلي كأنك أستاذ: " },
  { cmd: "لخص", hint: "لخّص نصًا بنقاط", text: "لخّصلي هالنص بنقاط مرتبة:\n" },
  { cmd: "اختبرني", hint: "أسئلة اختبار", text: "اختبرني بـ5 أسئلة عن: " },
  { cmd: "ترجم", hint: "ترجمة طبيعية", text: "ترجملي للإنجليزية بشكل طبيعي:\n" },
  { cmd: "اكتب", hint: "مسودة رسالة أو إيميل", text: "اكتبلي رسالة رسمية قصيرة عن: " },
  { cmd: "صحح", hint: "تصحيح وتحسين الصياغة", text: "صحّحلي لغويًا وحسّنلي الصياغة:\n" },
  { cmd: "خطة", hint: "خطة دراسة أو عمل", text: "حطلي خطة بخطوات واضحة وتواريخ لـ: " },
  { cmd: "قارن", hint: "مقارنة بجدول", text: "قارنلي بين  و  بجدول قصير" },
  { cmd: "أفكار", hint: "عصف ذهني", text: "اعطيني 10 أفكار عن: " },
];
const plain = (t: string) => t.replace(/[ًٌٍَُِّْـ]/g, "").replace(/[أإآ]/g, "ا");

const greeting = (d: Date) => {
  const h = d.getHours();
  return h < 5 ? "سهرانين" : h < 12 ? "صباح الخير" : h < 17 ? "أهلين" : h < 22 ? "مسا الخير" : "سهرانين";
};

const COMMANDS_EN = [
  { cmd: "solve", hint: "Solve a problem with steps", text: "Solve this problem and show the steps: " },
  { cmd: "explain", hint: "Explain like a teacher", text: "Explain this like a teacher would: " },
  { cmd: "summarize", hint: "Summarize into points", text: "Summarize this into clear bullet points:\n" },
  { cmd: "quiz", hint: "Test me", text: "Quiz me with 5 questions about: " },
  { cmd: "translate", hint: "Natural translation", text: "Translate this into Arabic in a natural way:\n" },
  { cmd: "write", hint: "Draft a message or email", text: "Write a short formal message about: " },
  { cmd: "fix", hint: "Proofread and improve", text: "Proofread this and improve the wording:\n" },
  { cmd: "plan", hint: "A study or work plan", text: "Make me a plan with clear steps and dates for: " },
  { cmd: "compare", hint: "Compare in a table", text: "Compare  and  in a short table" },
  { cmd: "ideas", hint: "Brainstorm", text: "Give me 10 ideas about: " },
];

const SUGGESTIONS = [
  "حلّ المعادلة 2x + 3 = 11 مع الشرح",
  "اشرحلي درس التمثيل الضوئي كأنك أستاذ",
  "بكرا لازم أشتري هدية لأمي",
  "شو عندي الأسبوع الجاي؟",
];

function errorText(error: Error | undefined, t: (s: string) => string) {
  const m = error?.message ?? "";
  if (m.includes("AI_NOT_CONFIGURED")) return t("الذكاء الاصطناعي مش مفعّل لسا: لازم تحط AI_API_KEY بملف .env.");
  if (m.includes("SUSPENDED")) return t("حسابك موقوف حالياً. تواصل مع الدعم.");
  if (m.includes("MAINTENANCE")) return (/"message":"([^"]+)"/.exec(m)?.[1] ?? t("Oplex بالصيانة هلق، برجع بعد شوي."));
  if (m.includes("RATE_LIMITED")) return t("بعتت رسائل كثير بسرعة. استنى دقيقة.");
  return t("صار خطأ. جرّب مرة ثانية.");
}

export function Chat({
  conversationId,
  initialMessages,
  decisions,
  loadedAt,
  initialPrompt,
  userName,
  incognito = false,
}: {
  userName?: string;
  /** A hidden chat: not saved in the list, nothing learned from it, no photos; erased after a while. */
  incognito?: boolean;
  initialPrompt?: string; // from the dashboard's "ask Oplex" box (/chat?q=…)
  loadedAt: string; // server time when initialMessages were read
  conversationId: string;
  initialMessages: UIMessage[];
  decisions: Record<string, string>;
}) {
  const tx = useT();
  const locale = useLocale();
  const commands = locale === "en" ? COMMANDS_EN : COMMANDS;
  const bot = useAssistantName();
  const [input, setInput] = useState("");
  const [decided, setDecided] = useState(decisions);
  const [photos, setPhotos] = useState<Attachment[]>([]);
  const [reading, setReading] = useState<{ done?: number; total?: number; label?: string; wait?: boolean } | null>(null); // "reading photo 3/20" / "solving…"
  const [zoom, setZoom] = useState<string | null>(null); // full-screen photo
  const [videoBusy, setVideoBusy] = useState(false); // frames are being taken from a video / its sound is being turned into text
  const [speech, setSpeech] = useState(""); // what was said in the attached video
  const [note, setNote] = useState<string | null>(null); // a short line above the photos (why a video was refused…)
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true); // follow the stream only while the reader is at the bottom
  const [atBottom, setAtBottom] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [today] = useState(() => new Date());
  // Times and day labels depend on the reader's timezone: the server (UTC) and the browser differ, so they are only drawn once hydrated.
  const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false);
  const [slashIdx, setSlashIdx] = useState(0);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [dictating, setDictating] = useState(false);
  const recRef = useRef<SpeechRec | null>(null);
  const canDictate = useSyncExternalStore(
    () => () => {},
    () => Boolean(getRecognition()),
    () => false,
  );

  const [voiceOpen, setVoiceOpen] = useState(false); // voice mode: a spoken conversation, full screen
  const canVoice = useSyncExternalStore(
    () => () => {},
    () => typeof navigator.mediaDevices?.getUserMedia === "function" && typeof (window.AudioContext ?? (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext) === "function",
    () => false,
  );

  const router = useRouter();
  const credits = useBilling();
  const chatModel = useChatModel();
  const [mode, setMode] = useState<PickedMode | null>(null); // how the NEXT message should be answered (picked with a pill)
  const pickMode = setMode;
  const site = useSiteNotice();
  const paused = Boolean(site?.maintenance && !site.maintenance.bypass); // the owner paused the chat for everyone
  const exhausted = Boolean(credits && credits.status.totalLeft < 1); // out of credits: the message box is replaced by a lock
  const titled = useRef(initialMessages.length > 0);
  const quotaSeen = useRef<Error | null>(null); // the "not enough credits" error we already refreshed the credits for
  const { messages, sendMessage, regenerate, status, error, setMessages, stop } = useChat({
    id: conversationId,
    experimental_throttle: 40, // batch stream updates → fewer re-renders, smoother typing
    // First exchange gives the chat its title → refresh the server-rendered header/list once.
    onData: (part) => {
      if (part.type === "data-progress") setReading((cur) => ({ ...cur, ...(part.data as object) }));
    },
    onFinish: () => {
      setReading(null);
      refreshBilling(); // credits were spent
      refreshChats(); // the first exchange names the chat → update the list
      if (!titled.current) {
        titled.current = true;
        router.refresh();
      }
    },
    messages: initialMessages,
    transport: new DefaultChatTransport({
      api: "/api/chat",
      // Send ONLY the new text — history lives on the server.
      prepareSendMessagesRequest: ({ messages, trigger, body: extra }) => {
        if (trigger === "regenerate-message") return { body: { text: "", conversationId, regenerate: true } }; // the server re-answers its own last user message
        const last = messages[messages.length - 1];
        const text = last.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
        const imageIds = last.parts.flatMap((p) => (p.type === "file" ? [uploadId(p.url) ?? []] : [])).flat();
        return { body: { text, conversationId, ...(imageIds.length ? { imageIds } : {}), ...(extra?.editLast ? { editLast: true } : {}), ...(extra?.mode ? { mode: extra.mode } : {}), ...(extra?.model ? { model: extra.model } : {}), ...(extra?.voice ? { voice: true } : {}), ...(extra?.frames ? { frames: extra.frames } : {}), ...(extra?.transcript ? { transcript: extra.transcript } : {}) } };
      },
    }),
  });

  const busy = status === "submitted" || status === "streaming";

  // Messages that arrive while a reply is streaming wait here: appending mid-stream
  // makes the SDK push the streaming message a 2nd time (duplicate ids).
  const queued = useRef<UIMessage[]>([]);
  const busyRef = useRef(busy);
  const append = useCallback(
    (fresh: UIMessage[]) => {
      if (busyRef.current) queued.current.push(...fresh);
      else setMessages((prev) => [...prev, ...fresh.filter((m) => !prev.some((p) => p.id === m.id))]);
    },
    [setMessages],
  );
  useEffect(() => {
    if (error && /QUOTA|MAINTENANCE/.test(error.message) && quotaSeen.current !== error) {
      quotaSeen.current = error;
      refreshBilling(); // the server says no credits / paused: show the lock
      refreshSiteNotice();
    }
  }, [error]);

  useEffect(() => {
    busyRef.current = busy;
    if (!busy && queued.current.length) {
      const q = queued.current;
      queued.current = [];
      append(q);
    }
  }, [busy, append]);

  // Pick up proactive messages (follow-ups) that arrive while this chat is open.
  const sinceRef = useRef<string>(loadedAt);
  useEffect(() => {
    if (busy) return;
    let cancelled = false;
    const fetchNew = async () => {
      const res = await fetch(`/api/conversations/${conversationId}/messages?since=${encodeURIComponent(sinceRef.current)}`, { cache: "no-store" }).catch(() => null);
      if (!res?.ok || cancelled) return;
      const { messages: fresh, serverTime } = (await res.json()) as { messages: UIMessage[]; serverTime: string };
      sinceRef.current = serverTime;
      if (fresh.length) append(fresh);
    };
    const t = setInterval(fetchNew, 20_000);
    window.addEventListener("nova:new", fetchNew);
    return () => {
      cancelled = true;
      clearInterval(t);
      window.removeEventListener("nova:new", fetchNew);
    };
  }, [busy, conversationId, append]);

  // Follow the answer as it is written — but never yank the page away from someone who scrolled up to re-read.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !stick.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: status === "streaming" ? "auto" : "smooth" });
  }, [messages, status, reading]);
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    stick.current = near;
    setAtBottom(near);
  };
  const jumpDown = () => {
    stick.current = true;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  };

  // Read an answer aloud (the browser's own voice; formulas are said in words, symbols and emojis are skipped).
  const speak = (m: UIMessage) => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const wasThis = speakingId === m.id;
    synth.cancel();
    if (wasThis) return setSpeakingId(null);
    const u = new SpeechSynthesisUtterance(speakable(textOfMessage(m), locale));
    u.lang = locale === "ar" ? "ar-JO" : "en-US";
    u.rate = 0.96;
    const voice = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith(locale));
    if (voice) u.voice = voice;
    u.onend = u.onerror = () => setSpeakingId((cur) => (cur === m.id ? null : cur));
    setSpeakingId(m.id);
    synth.speak(u);
  };
  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  // Dictation: tap the mic, talk, tap again. Arabic (Jordan) first.
  const toggleDictation = () => {
    if (dictating) return recRef.current?.stop();
    const Rec = getRecognition();
    if (!Rec) return;
    const rec = new Rec();
    rec.lang = locale === "ar" ? "ar-JO" : "en-US";
    rec.interimResults = false;
    rec.continuous = true;
    rec.onresult = (e) => {
      const said = Array.from(e.results as ArrayLike<ArrayLike<{ transcript: string }>>).map((r) => r[0].transcript).join(" ").trim();
      if (said) setInput((cur) => `${cur}${cur && !/\s$/.test(cur) ? " " : ""}${said}`.slice(0, 2000));
    };
    rec.onend = rec.onerror = () => setDictating(false);
    recRef.current = rec;
    setDictating(true);
    rec.start();
  };

  // Keyboard: Esc stops the answer; ⌘/Ctrl+K jumps to the input.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && busyRef.current) stop();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stop]);

  const uploading = videoBusy || photos.some((a) => !a.url && !a.failed);
  const ready = photos.filter((a) => a.url);

  /** Shrink + upload each photo (a few at a time); the thumbnail shows instantly. */
  const flash = (text: string) => {
    setNote(text);
    setTimeout(() => setNote((cur) => (cur === text ? null : cur)), 6000);
  };

  /** A video becomes a few frames (sent like photos) and, if it has sound, the text of what is said. Nothing of the video itself is uploaded. */
  const addVideo = async (file: File) => {
    if (photos.some((a) => a.at !== undefined) || videoBusy) return flash(tx("ضيف فيديو واحد بكل رسالة."));
    const room = Math.min(MAX_PHOTOS, credits?.status.maxPhotos ?? 3) - photos.length;
    if (room < 1) return flash(tx("ما في مكان للقطات الفيديو: احذف صور، أو رقّي لـ Pro عشان صور أكثر بالرسالة."));
    setVideoBusy(true);
    try {
      const { frames, duration } = await readVideoFrames(file, room);
      const added = frames.map((f) => ({ key: crypto.randomUUID(), preview: URL.createObjectURL(f.blob), mediaType: "image/jpeg", at: f.at, of: duration, blob: f.blob }));
      setPhotos((cur) => [...cur, ...added.map((a) => ({ key: a.key, preview: a.preview, mediaType: a.mediaType, at: a.at, of: a.of }))]);
      const sound = audioPieces(file, duration)
        .then((p) => (p ? transcribePieces(p) : ""))
        .then(setSpeech)
        .catch(() => undefined);
      let next = 0;
      const worker = async () => {
        while (next < added.length) {
          const a = added[next++];
          try {
            const up = await uploadImage(a.blob);
            setPhotos((cur) => cur.map((x) => (x.key === a.key ? { ...x, url: up.url, mediaType: up.mediaType } : x)));
          } catch {
            setPhotos((cur) => cur.map((x) => (x.key === a.key ? { ...x, failed: true } : x)));
          }
        }
      };
      await Promise.all([worker(), worker(), worker(), sound]);
    } catch {
      flash(tx("ما قدرت أفتح هالفيديو — الصيغة ممكن ما تكون مدعومة بمتصفحك. جرّب mp4."));
    } finally {
      setVideoBusy(false);
    }
  };

  const addPhotos = async (all: File[]) => {
    if (incognito) return flash(tx("الصور والفيديو مش متاحة بالمحادثة المخفية."));
    const video = all.find(isVideo);
    if (video) void addVideo(video);
    const files = all.filter((f) => !isVideo(f));
    const room = MAX_PHOTOS - photos.length;
    const picked = files.filter((f) => f.type.startsWith("image/")).slice(0, Math.max(0, room));
    if (!picked.length) return;
    const edge = edgeFor(photos.length + picked.length);
    const added = picked.map((f) => ({ key: crypto.randomUUID(), preview: URL.createObjectURL(f), mediaType: "image/jpeg", file: f }));
    setPhotos((cur) => [...cur, ...added.map(({ key, preview, mediaType }) => ({ key, preview, mediaType }))]);
    let next = 0;
    const worker = async () => {
      while (next < added.length) {
        const a = added[next++];
        try {
          const up = await uploadImage(await shrinkImage(a.file, edge));
          setPhotos((cur) => cur.map((x) => (x.key === a.key ? { ...x, url: up.url, mediaType: up.mediaType } : x)));
        } catch (e) {
          setPhotos((cur) => cur.map((x) => (x.key === a.key ? { ...x, failed: true } : x)));
          flash(tx(uploadFailure(e)));
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  };
  const removePhoto = (key: string) => {
    const next = photos.filter((x) => x.key !== key);
    setPhotos(next);
    if (!next.some((x) => x.at !== undefined)) setSpeech(""); // no frames left → the words of that video are not needed either
  };

  const draftKey = `nova:draft:${conversationId}`;
  const saveDraft = (v: string) => {
    try {
      if (v.trim()) localStorage.setItem(draftKey, v);
      else localStorage.removeItem(draftKey);
    } catch {
      /* private mode: no draft, nothing lost but convenience */
    }
  };
  // Come back to a half-written message (a refresh, a tab switch, a crash): it was kept in this browser.
  useEffect(() => {
    let alive = true;
    void Promise.resolve().then(() => {
      try {
        const saved = localStorage.getItem(draftKey);
        if (alive && saved) setInput((cur) => cur || saved);
      } catch {
        /* no storage */
      }
    });
    return () => {
      alive = false;
    };
  }, [draftKey]);

  const send = (text: string) => {
    const t = text.trim();
    if ((!t && !ready.length) || busy || uploading || exhausted || paused) return;
    const files = ready.map((a) => ({ type: "file" as const, mediaType: a.mediaType, url: a.url! }));
    const frames = ready.flatMap((a) => (a.at !== undefined && a.url ? [{ id: uploadId(a.url)!, at: Math.round(a.at * 10) / 10, of: Math.round((a.of ?? a.at) * 10) / 10 }] : []));
    const msg = { text: t || (files.length === 1 ? tx("اشرحلي شو بهالصورة") : tx("اشرحلي شو بهالصور")), metadata: nowMeta(), ...(files.length ? { files } : {}) };
    const useModel = chatModel === "pro" && credits?.status.plan === "PRO" ? "pro" : undefined; // Oplex Pro is for subscribers
    const sendOpts = mode || frames.length || useModel ? { body: { ...(mode ? { mode } : {}), ...(useModel ? { model: useModel } : {}), ...(frames.length ? { frames, ...(speech.trim() ? { transcript: speech.trim().slice(0, 6000) } : {}) } : {}) } } : undefined;
    // "وين أنا؟" → get a fresh GPS fix first (max ~6 s) so the answer is the real, current place.
    if (WHERE_AM_I.test(t)) void Promise.race([sendLocationNow(0, 6000), new Promise((r) => setTimeout(r, 6500))]).then(() => sendMessage(msg, sendOpts));
    else sendMessage(msg, sendOpts);
    setInput("");
    pickMode(null);
    saveDraft("");
    setPhotos([]);
    setSpeech("");
    stick.current = true;
    inputRef.current?.focus();
  };

  /** A sentence said in voice mode. The answer is spoken, so the server is told to answer like a person on a call. */
  const voiceSend = (text: string) => {
    const t = text.trim().slice(0, 2000);
    if (!t || exhausted || paused) return false;
    const useModel = chatModel === "pro" && credits?.status.plan === "PRO" ? "pro" : undefined;
    const go = () => sendMessage({ text: t, metadata: nowMeta() }, { body: { voice: true, ...(useModel ? { model: useModel } : {}) } });
    stick.current = true;
    if (busyRef.current) {
      stop();
      setTimeout(go, 150);
    } else go();
    return true;
  };
  const voiceLines = useMemo(() => (voiceOpen ? messages.map((m) => ({ id: m.id, role: m.role, text: textOfMessage(m) })) : []), [voiceOpen, messages]);

  /** Save an edited message: everything from it on is replaced by the new exchange. */
  const saveEdit = () => {
    if (!editing || busy) return;
    const t = editing.text.trim();
    const idx = messages.findIndex((m) => m.id === editing.id);
    if (!t || idx < 0) return;
    const files = messages[idx].parts.filter((p) => p.type === "file").map((p) => ({ type: "file" as const, mediaType: p.mediaType, url: p.url }));
    stick.current = true;
    setMessages((prev) => prev.slice(0, idx));
    setEditing(null);
    sendMessage({ text: t, metadata: nowMeta(), ...(files.length ? { files } : {}) }, { body: { editLast: true } });
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void addPhotos([...e.dataTransfer.files]);
  };

  // Dashboard quick-ask: send it once, then drop ?q= from the URL. Deferred a tick so a
  // dev StrictMode remount (which stops in-flight requests) can't swallow it.
  const sentInitial = useRef(false);
  useEffect(() => {
    if (!initialPrompt || sentInitial.current) return;
    const t = setTimeout(() => {
      sentInitial.current = true;
      sendMessage({ text: initialPrompt });
      window.history.replaceState(null, "", "/chat"); // a reload must not re-send it
    }, 0);
    return () => clearTimeout(t);
  }, [initialPrompt, sendMessage, conversationId]);

  // "تصدير": the whole chat as a Markdown file (built here, from what's on screen — nothing is sent anywhere).
  useEffect(() => {
    const onExport = () => {
      const day = new Date().toISOString().slice(0, 10);
      const md = [`# ${bot} — ${day}`, ...messages.map((m) => `**${m.role === "user" ? tx("أنت") : bot}**${atOf(m) ? ` · ${timeLabel(atOf(m), locale)}` : ""}\n\n${textOfMessage(m)}`).filter((x) => x.length > 12)].join("\n\n---\n\n");
      const url = URL.createObjectURL(new Blob([md], { type: "text/markdown;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `nova-${day}.md`;
      a.click();
      URL.revokeObjectURL(url);
    };
    window.addEventListener("nova:export", onExport);
    return () => window.removeEventListener("nova:export", onExport);
  }, [messages, bot, tx, locale]);

  const slashQuery = input.startsWith("/") && !/\s/.test(input.slice(1)) ? plain(input.slice(1)) : null;
  const slashMatches = slashQuery === null ? [] : commands.filter((c) => plain(c.cmd).startsWith(slashQuery) || plain(c.hint).includes(slashQuery));
  const pickCommand = (c: (typeof COMMANDS)[number]) => {
    setInput(c.text);
    setSlashIdx(0);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(c.text.length, c.text.length);
      }
    });
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    send(input);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (slashMatches.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setSlashIdx((i) => (i + (e.key === "ArrowDown" ? 1 : slashMatches.length - 1)) % slashMatches.length);
        return;
      }
      if ((e.key === "Enter" || e.key === "Tab") && !e.nativeEvent.isComposing) {
        e.preventDefault();
        pickCommand(slashMatches[Math.min(slashIdx, slashMatches.length - 1)]);
        return;
      }
      if (e.key === "Escape") return setInput("");
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(input);
    }
  };

  const onDecided = (pendingId: string, s: string, message: UIMessage | null) => {
    setDecided((d) => ({ ...d, [pendingId]: s }));
    if (message) append([message]);
  };
  const shown = messages.filter((m, i) => messages.findIndex((x) => x.id === m.id) === i);

  const [initialIds] = useState(() => new Set(initialMessages.map((m) => m.id)));
  const lastMsg = shown[shown.length - 1];
  const lastId = lastMsg?.id;
  const lastUser = [...shown].reverse().find((m) => m.role === "user");
  const lastAssistant = [...shown].reverse().find((m) => m.role === "assistant");
  const replies = (() => {
    if (busy || !lastAssistant || lastAssistant.id !== lastId || !textOfMessage(lastAssistant)) return [];
    const asked = splitSuggestions(rawTextOfMessage(lastAssistant)).suggestions;
    if (asked.length) return asked; // the ones Oplex wrote for THIS answer
    const st = detectStudy(textOfMessage(lastUser ?? lastAssistant));
    return quickRepliesFor({ math: st.math, lesson: st.lesson, photos: Boolean(lastUser?.parts.some((p) => p.type === "file")) }).map((r) => tx(r));
  })();

  return (
    <div
      className="nova-ambient relative flex h-full flex-col"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={onDrop}
    >
      {dragging && (
        <div className="nova-fade pointer-events-none absolute inset-3 z-30 grid place-items-center rounded-2xl border border-dashed border-accent/50 bg-background/80 text-[15px] font-light text-accent">{tx("أفلت الصور هون (حتى 20)")}</div>
      )}
      {incognito && (
        <div role="status" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-b border-line bg-foreground/[0.03] px-5 py-2 text-center text-[12.5px] font-light text-muted">
          <span className="inline-flex items-center gap-2">
            <Ghost className="size-[14px] text-accent" strokeWidth={1.6} aria-hidden />
            {tx("محادثة مخفية: ما بتنحفظ، ما بتنتذكّر، وما بتشوف تقويمك أو مهامك. بتنمسح بعد ساعتين.")}
          </span>
          <button
            type="button"
            onClick={async () => {
              await fetch(`/api/conversations/${conversationId}`, { method: "DELETE" }).catch(() => undefined);
              refreshChats();
              router.push("/chat");
            }}
            className="rounded-full border border-line-strong px-3 py-1 text-[12px] text-foreground transition-colors hover:border-accent hover:text-accent"
          >
            {tx("إنهاء ومسح الآن")}
          </button>
        </div>
      )}
      <div ref={scrollRef} onScroll={onScroll} className="nova-scroll nova-edges flex-1 overflow-y-auto px-6 pb-12 pt-6 md:px-10">
        <div className="mx-auto flex max-w-2xl flex-col">
          {messages.length === 0 && (
            <div className="nova-fade flex flex-col items-center pt-10 text-center md:pt-24">
              <span className="nova-hero" aria-hidden>
                <span className="nova-mark size-9" />
              </span>
              <p style={markStyle(bot)} className="mt-14 text-[13px] font-medium tracking-[0.38em] text-accent/80">{bot}</p>
              <p suppressHydrationWarning className="mt-5 text-4xl font-light leading-tight tracking-tight md:text-[3.4rem]">
                {tx(greeting(today))}
                {userName ? tx("، {userName}", { userName }) : ""}
              </p>
              <p className="mt-4 max-w-md text-[16px] font-light leading-relaxed text-muted">{tx("شو بدك نعمل؟ احكيلي بكلامك، أو صوّرلي ورقة أو تمرين، وأنا بحلّها وبشرحها وبنظّم يومك.")}</p>
              <ul className="mt-12 grid w-full max-w-xl gap-2.5 text-start sm:grid-cols-2">
                {SUGGESTIONS.map((ar, i) => {
                  const s = tx(ar);
                  return (
                  <li key={s} className="nova-rise" style={{ animationDelay: `${150 + i * 70}ms` }}>
                    <button
                      type="button"
                      onClick={() => send(s)}
                      className="group flex h-full w-full items-start justify-between gap-3 rounded-2xl border border-line px-4 py-3.5 text-start text-[14.5px] font-light leading-6 text-muted transition-all duration-300 hover:border-accent/30 hover:bg-accent/[0.04] hover:text-foreground"
                    >
                      <span>{s}</span>
                      <Arrow className="mt-0.5 text-faint group-hover:text-accent" />
                    </button>
                  </li>
                );
                })}
              </ul>
            </div>
          )}

          {shown.map((m, mi) => {
            const user = m.role === "user";
            const fresh = !initialIds.has(m.id);
            const hasContent = m.parts.some((p) => (p.type === "text" && p.text.trim()) || p.type === "file" || isToolUIPart(p));
            const pics = m.parts.filter((p) => p.type === "file");
            if (!hasContent && !(m.id === lastId && busy)) return null;
            const prev = shown[mi - 1];
            const label = !prev || prev.role !== m.role; // a small name above each turn, not around it
            const at = atOf(m);
            const prevAt = prev ? atOf(prev) : undefined;
            const newDay = hydrated && Boolean(at) && (!prevAt || dayKey(prevAt) !== dayKey(at!)) && (Boolean(prev) || dayLabel(at!, today, locale, tx) !== tx("اليوم"));
            return (
              <div key={m.id} className={`group/msg flex min-w-0 flex-col gap-3 ${user ? "" : "nova-thread"} ${label ? (mi === 0 ? "" : "mt-11") : "mt-4"} ${fresh ? "nova-rise" : ""}`}>
                {newDay && (
                  <p className="mb-2 mt-1 flex items-center gap-4 text-[12px] font-light text-faint">
                    <span className="h-px flex-1 bg-line" />
                    {dayLabel(at!, today, locale, tx)}
                    <span className="h-px flex-1 bg-line" />
                  </p>
                )}
                {label && (
                  <p className="flex items-baseline gap-2.5">
                    {!user && <span className="nova-mark size-[9px] self-center" aria-hidden />}
                    <span style={user ? undefined : markStyle(bot)} className={`text-[11.5px] font-medium ${user ? "text-faint" : "tracking-[0.3em] text-accent/80"}`}>{user ? tx("أنت") : bot}</span>
                    {at && <span suppressHydrationWarning className="text-[11px] font-light tabular-nums text-faint/70">{hydrated ? timeLabel(at, locale) : ""}</span>}
                  </p>
                )}
                {pics.length > 0 && (
                  <div className={`grid gap-1.5 ${pics.length === 1 ? "grid-cols-1" : "w-[min(26rem,100%)] grid-cols-4"}`}>
                    {pics.map((p, i) => (
                      <button key={i} type="button" onClick={() => setZoom(p.type === "file" ? p.url : null)} aria-label={tx("تكبير الصورة {v1}", { v1: i + 1 })} className="block justify-self-start overflow-hidden rounded-lg">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.type === "file" ? p.url : ""} alt={tx("صورة {v1}", { v1: i + 1 })} loading="lazy" className={`object-cover opacity-95 transition-opacity duration-300 hover:opacity-100 ${pics.length === 1 ? "max-h-56 max-w-[min(18rem,100%)] rounded-lg" : "aspect-square w-full rounded-lg"}`} />
                      </button>
                    ))}
                  </div>
                )}
                {m.parts.map((part, i) => {
                  if (part.type === "text" && part.text.trim())
                    return user ? (
                      editing?.id === m.id ? (
                        <div key={i} className="nova-fade flex flex-col gap-2">
                          <textarea
                            autoFocus
                            value={editing.text}
                            onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) saveEdit();
                              if (e.key === "Escape") setEditing(null);
                            }}
                            rows={Math.min(8, Math.max(2, editing.text.split("\n").length))}
                            maxLength={2000}
                            aria-label={tx("تعديل الرسالة")}
                            className="w-full resize-none rounded-xl border border-line-strong bg-surface px-4 py-3 text-[16px] font-light leading-8 outline-none focus:border-accent/50"
                          />
                          <div className="flex items-center gap-4 text-[13px]">
                            <button type="button" onClick={saveEdit} disabled={!editing.text.trim() || busy} className="font-medium text-accent transition-opacity hover:opacity-80 disabled:opacity-40">{tx("حفظ وجاوب")}</button>
                            <button type="button" onClick={() => setEditing(null)} className="text-muted transition-colors hover:text-foreground">{tx("إلغاء")}</button>
                          </div>
                        </div>
                      ) : (
                        <div key={i} className="whitespace-pre-wrap break-words text-[16px] leading-8 text-foreground">
                          {part.text}
                        </div>
                      )
                    ) : (
                      <div key={i} className="w-full break-words text-foreground/95">
                        <TypedMarkdown text={part.text} live={m.id === lastId && status === "streaming"} />
                      </div>
                    );
                  if (isToolUIPart(part)) {
                    const idx = m.parts.slice(0, i).filter((p) => isToolUIPart(p)).length;
                    const out = "output" in part ? (part.output as { pending_action_id?: string }) : undefined;
                    return (
                      <ToolPart
                        key={i}
                        name={getToolName(part)}
                        state={part.state}
                        output={"output" in part ? part.output : undefined}
                        decided={out?.pending_action_id ? decided[out.pending_action_id] : undefined}
                        onDecided={onDecided}
                        index={idx}
                        input={part.input}
                        canAnswer={!busy && m.id === lastId}
                        onAnswer={send}
                      />
                    );
                  }
                  return null;
                })}
                {!busy && hasContent && textOfMessage(m) && editing?.id !== m.id && (
                  <MessageActions
                    text={textOfMessage(m)}
                    speaking={speakingId === m.id}
                    onSpeak={user ? undefined : () => speak(m)}
                    onRegenerate={!user && m.id === lastId ? () => { stick.current = true; void regenerate(); } : undefined}
                    onEdit={user && m.id === lastUser?.id ? () => setEditing({ id: m.id, text: textOfMessage(m) }) : undefined}
                    disabled={busy}
                  />
                )}
                {m.id === lastId && !user && <QuickReplies items={replies} onPick={send} />}
              </div>
            );
          })}

          {busy && !(lastMsg?.role === "assistant" && lastMsg.parts.some((p) => (p.type === "text" && p.text.trim()) || isToolUIPart(p))) && (
            <Thinking name={bot} label={reading ? (reading.label ?? (reading.wait ? tx("المزوّد حدّد سرعة القراءة، عم أكمل الصور بالدور… {v1}/{v2}", { v1: reading.done ?? 0, v2: reading.total ?? 0 }) : tx("عم أقرأ الصور… {v1}/{v2}", { v1: reading.done ?? 0, v2: reading.total ?? 0 }))) : undefined} />
          )}

          {error && (parseQuotaError(error.message) ? (
            exhausted && parseQuotaError(error.message)!.error === "QUOTA" ? null : <QuotaNotice error={parseQuotaError(error.message)!} />
          ) : (
            <p role="alert" className="nova-rise mt-6 border-s border-danger ps-4 text-sm text-danger">
              {errorText(error, tx)}
            </p>
          ))}
          <div ref={bottomRef} />
        </div>
      </div>

      {!atBottom && messages.length > 0 && (
        <button
          type="button"
          onClick={jumpDown}
          aria-label={tx("انزل لآخر المحادثة")}
          className="nova-fade absolute bottom-24 start-1/2 z-20 grid size-9 -translate-x-1/2 place-items-center rounded-full border border-line-strong bg-surface text-muted shadow-lg transition-colors hover:text-foreground md:bottom-28"
        >
          <ArrowDown className="size-4" strokeWidth={1.7} aria-hidden />
        </button>
      )}
      {zoom && (
        <div className="nova-fade fixed inset-0 z-50 grid place-items-center bg-black/85 p-4" role="dialog" aria-modal="true" aria-label={tx("عرض الصورة")} onClick={() => setZoom(null)} onKeyDown={(e) => e.key === "Escape" && setZoom(null)} tabIndex={-1} ref={(el) => el?.focus()}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="" className="max-h-full max-w-full rounded-lg object-contain" />
          <button type="button" aria-label={tx("إغلاق")} className="absolute end-4 top-4 grid size-10 place-items-center rounded-full bg-white/10 text-white" onClick={() => setZoom(null)}>
            <X className="size-5" aria-hidden />
          </button>
        </div>
      )}
      <form onSubmit={onSubmit} className="px-6 pb-4 pt-1 md:px-10 md:pb-7">
        <input ref={galleryRef} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { void addPhotos([...(e.target.files ?? [])]); e.target.value = ""; }} />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void addPhotos([...(e.target.files ?? [])]); e.target.value = ""; }} />
        {paused && site?.maintenance ? <MaintenanceLock message={site.maintenance.message} until={site.maintenance.until} /> : exhausted && credits && <CreditsLock status={credits.status} />}
        <div className={`nova-composer mx-auto max-w-2xl ${exhausted || paused ? "hidden" : ""}`}>
          {slashMatches.length > 0 && (
            <ul role="listbox" aria-label={tx("أوامر سريعة")} className="nova-fade absolute inset-x-0 bottom-full z-20 mb-2 overflow-hidden rounded-2xl border border-line-strong bg-surface py-1.5 shadow-lg">
              {slashMatches.map((c, i) => (
                <li key={c.cmd} role="option" aria-selected={i === slashIdx}>
                  <button
                    type="button"
                    onMouseEnter={() => setSlashIdx(i)}
                    onClick={() => pickCommand(c)}
                    className={`flex w-full items-baseline gap-3 px-4 py-2 text-start text-[14px] transition-colors ${i === slashIdx ? "bg-foreground/[0.06] text-foreground" : "text-muted"}`}
                  >
                    <span className="font-medium text-accent">/{c.cmd}</span>
                    <span className="font-light">{c.hint}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <ModeChips value={mode} onChange={pickMode} />

          {(note || (videoBusy && !photos.some((a) => a.at !== undefined))) && (
            <p role="status" className="flex items-center gap-2 px-5 pt-3.5 text-xs text-muted">
              {videoBusy && !note && <span className="nova-orb size-1 rounded-full bg-accent" aria-hidden />}
              {note ?? tx("عم أجهّز الفيديو…")}
            </p>
          )}
          {photos.length > 0 && (
            <div className="nova-scroll flex gap-2 overflow-x-auto px-4 pb-1 pt-3.5" aria-label={tx("الصور المرفقة")}>
              {photos.map((a, i) => (
                <div key={a.key} className="relative size-14 shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={a.preview} alt={tx("صورة {v1}", { v1: i + 1 })} className={`size-14 rounded-lg border border-line object-cover ${a.url ? "" : a.failed ? "opacity-30" : "animate-pulse opacity-60"}`} />
                  {a.failed && <span className="absolute inset-0 grid place-items-center text-xs text-danger">{tx("فشل")}</span>}
                  {a.at !== undefined && (
                    <span dir="ltr" className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-center gap-0.5 rounded-b-lg bg-black/55 py-px text-[9.5px] text-white/90">
                      <Video className="size-2.5" aria-hidden /> {mmss(a.at)}
                    </span>
                  )}
                  <button type="button" onClick={() => removePhoto(a.key)} aria-label={tx("إزالة الصورة")} className="absolute -end-1.5 -top-1.5 grid size-[18px] place-items-center rounded-full bg-foreground text-background">
                    <X className="size-3" aria-hidden />
                  </button>
                </div>
              ))}
              <p className="shrink-0 self-center ps-1 text-xs text-muted">{photos.length}/{MAX_PHOTOS}</p>
            </div>
          )}

          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              saveDraft(e.target.value);
            }}
            onKeyDown={onKeyDown}
            onPaste={(e) => {
              const imgs = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
              if (imgs.length) {
                e.preventDefault();
                void addPhotos(imgs);
              }
            }}
            rows={1}
            maxLength={2000}
            placeholder={mode === "deep" ? tx("اسأل سؤال صعب، بفكّر فيه بعمق…") : mode === "live" ? tx("شو بدك أدوّر عليه بالنت؟") : mode === "lesson" ? tx("شو الموضوع اللي بدك أشرحه؟") : mode === "exam" ? tx("بأي مادة وموضوع بدك الامتحان؟") : photos.some((a) => a.at !== undefined) ? tx("شو بدك أسأل عن الفيديو؟ (أو ابعت وبحكيلك شو فيه)") : photos.length ? tx("شو بدك أسأل عن الصور؟ (أو ابعت وبشرحلك)") : tx("اكتب لـ {bot}… (اكتب / للأوامر السريعة)", { bot })}
            aria-label={tx("رسالتك لـ {bot}", { bot })}
            className="block max-h-48 min-h-[3.1rem] w-full resize-none bg-transparent px-5 pb-1 pt-4 text-[15.5px] font-light leading-7 outline-none placeholder:text-faint [field-sizing:content]"
          />

          <div className="flex items-center justify-between px-2.5 pb-2.5 pt-0.5">
            <div className="flex items-center">
              {!incognito && (
                <>
                <button type="button" onClick={() => galleryRef.current?.click()} disabled={photos.length >= MAX_PHOTOS} aria-label={tx("إرفاق صور أو فيديو (حتى 20)")} title={tx("إرفاق صور أو فيديو (حتى 20)")} className="grid size-9 place-items-center rounded-full text-faint transition-colors hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-30">
                  <ImagePlus className="size-[18px]" strokeWidth={1.5} aria-hidden />
                </button>
                <button type="button" onClick={() => cameraRef.current?.click()} disabled={photos.length >= MAX_PHOTOS} aria-label={tx("تصوير بالكاميرا")} title={tx("تصوير بالكاميرا")} className="grid size-9 place-items-center rounded-full text-faint transition-colors hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-30">
                  <Camera className="size-[18px]" strokeWidth={1.5} aria-hidden />
                </button>
                </>
              )}
              <ModelPicker isPro={credits?.status.plan === "PRO"} disabled={busy} />
              {canDictate && (
                <button
                  type="button"
                  onClick={toggleDictation}
                  aria-label={dictating ? tx("إيقاف التسجيل") : tx("اكتب بصوتك")}
                  title={dictating ? tx("إيقاف التسجيل") : tx("اكتب بصوتك")}
                  className={`grid size-9 place-items-center rounded-full transition-colors ${dictating ? "bg-accent/15 text-accent" : "text-faint hover:bg-foreground/[0.06] hover:text-foreground"}`}
                >
                  <Mic className={`size-[18px] ${dictating ? "nova-orb" : ""}`} strokeWidth={1.5} aria-hidden />
                </button>
              )}
            </div>
            <div className="flex items-center gap-3">
              {input.length > 1500 && <span className="text-[11px] tabular-nums text-faint">{input.length}/2000</span>}
              {busy ? (
                <button type="button" onClick={stop} aria-label={tx("إيقاف")} title={tx("إيقاف (Esc)")} className="grid size-9 place-items-center rounded-full border border-line-strong text-muted transition-colors hover:border-foreground/40 hover:text-foreground">
                  <Square className="size-3 fill-current" strokeWidth={1.6} aria-hidden />
                </button>
              ) : canVoice && !input.trim() && !ready.length && !exhausted && !paused ? (
                <button
                  type="button"
                  onClick={() => {
                    window.speechSynthesis?.cancel();
                    setSpeakingId(null);
                    setVoiceOpen(true);
                  }}
                  aria-label={tx("محادثة صوتية")}
                  title={tx("محادثة صوتية")}
                  className="grid size-9 place-items-center rounded-full bg-accent text-background shadow-[0_0_0_0_rgb(91_124_255/0)] transition-all duration-300 hover:shadow-[0_0_22px_0_rgb(91_124_255/0.55)]"
                >
                  <AudioLines className="size-[18px]" strokeWidth={2} aria-hidden />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={(!input.trim() && !ready.length) || uploading}
                  aria-label={tx("إرسال")}
                  className="grid size-9 place-items-center rounded-full bg-foreground text-background shadow-[0_0_0_0_rgb(91_124_255/0)] transition-all duration-300 hover:shadow-[0_0_22px_0_rgb(91_124_255/0.45)] disabled:bg-foreground/10 disabled:text-faint disabled:shadow-none"
                >
                  <ArrowUp className="size-[17px]" strokeWidth={2.1} aria-hidden />
                </button>
              )}
            </div>
          </div>
        </div>
        <p className="mx-auto mt-2 hidden max-w-2xl text-center text-[11px] font-light text-faint md:block">{tx("Enter للإرسال · Shift+Enter سطر جديد · Esc للإيقاف")}</p>
      </form>
      {voiceOpen && <VoiceMode locale={locale === "en" ? "en" : "ar"} messages={voiceLines} busy={busy} failed={status === "error"} onSend={voiceSend} onStop={stop} onClose={() => setVoiceOpen(false)} />}
    </div>
  );
}
