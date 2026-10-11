"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { ArrowUp, CalendarDays, Lock, ListChecks, Brain, Bell, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { TypedMarkdown } from "@/components/chat/typed-markdown";
import { Thinking } from "@/components/chat/thinking";
import { MaintenanceLock } from "@/components/shell/maintenance-lock";
import { useSiteNotice } from "@/components/shell/site-notice";
import { GuestWall } from "./guest-wall";
import { useT } from "@/lib/i18n/client";
import { Arrow } from "@/components/shell/arrow";

const KEY = "nova:guest-chat";
const LIMIT_FALLBACK = 4;

const SUGGESTIONS = [
  "حلّ المعادلة 2x + 3 = 11 مع الشرح",
  "اشرحلي التمثيل الضوئي كأنك أستاذ",
  "اكتبلي رسالة اعتذار لصديقي",
  "قارنلي بين React و Vue لمشروع صغير",
];

const LOCKED = [
  { icon: CalendarDays, text: "المواعيد والتقويم" },
  { icon: ListChecks, text: "المهام" },
  { icon: Bell, text: "التذكيرات" },
  { icon: Brain, text: "ذاكرة بتعرفك" },
];

const textOf = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join("").trim();

/**
 * A chat for someone who has not signed in: a plain AI, a handful of free messages, then an invitation to create an account — and a
 * plain list of what the account unlocks. The limit is enforced by the server (a signed cookie + per-address limits); this only shows it.
 */
export function GuestChat() {
  const tx = useT();
  const [used, setUsed] = useState(0);
  const [limit, setLimit] = useState(LIMIT_FALLBACK);
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const refreshUsed = useCallback(async () => {
    const r = await fetch("/api/guest-chat", { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return;
    const j = (await r.json()) as { used: number; limit: number };
    setUsed(j.used);
    setLimit(j.limit);
  }, []);

  const { messages, sendMessage, setMessages, status, error, stop } = useChat({
    transport: new DefaultChatTransport({ api: "/api/guest-chat" }),
    experimental_throttle: 40,
    onFinish: () => void refreshUsed(),
  });
  const busy = status === "submitted" || status === "streaming";

  // Keep the conversation across a refresh (the count of free messages lives on the server).
  useEffect(() => {
    let alive = true;
    void fetch("/api/guest-chat", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { used: number; limit: number } | null) => {
        if (alive && j) {
          setUsed(j.used);
          setLimit(j.limit);
        }
      })
      .catch(() => undefined);
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]") as UIMessage[];
      if (Array.isArray(saved) && saved.length) setMessages(saved.slice(-12));
    } catch {}
    return () => {
      alive = false;
    };
  }, [setMessages]);
  useEffect(() => {
    if (busy || !messages.length) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(messages.slice(-12)));
    } catch {}
  }, [messages, busy]);

  const site = useSiteNotice();
  const paused = Boolean(site?.maintenance); // the owner paused the chat
  const blocked = paused || used >= limit || /GUEST_LIMIT/.test(error?.message ?? "");
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: status === "streaming" ? "auto" : "smooth" });
  }, [messages, status, blocked]);
  const left = Math.max(0, limit - used);
  const lastId = messages[messages.length - 1]?.id;
  const lastIsAssistantWithText = messages[messages.length - 1]?.role === "assistant" && textOf(messages[messages.length - 1]).length > 0;

  const send = (text: string) => {
    const t = text.trim();
    if (!t || busy || blocked) return;
    setInput("");
    void sendMessage({ text: t });
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    send(input);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(input);
    }
  };

  const errorText = error && !/GUEST_LIMIT/.test(error.message) ? (/MAINTENANCE/.test(error.message) ? tx("Oplex بالصيانة هلق، برجع بعد شوي.") : /GUEST_BUSY|429/.test(error.message) ? tx("في ضغط هلق. جرّب بعد شوي.") : error.message.startsWith("{") ? tx("صار خطأ. جرّب كمان مرة.") : error.message) : null;

  return (
    <div className="nova-ambient relative flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} className="nova-scroll nova-edges flex-1 overflow-y-auto px-5 pb-10 pt-6 md:px-10">
        <div className="mx-auto flex max-w-2xl flex-col">
          {messages.length === 0 && (
            <div className="nova-fade flex flex-col items-center pt-8 text-center md:pt-20">
              <span className="nova-hero" aria-hidden>
                <span className="nova-mark size-9" />
              </span>
              <p className="mt-14 text-[13px] font-medium tracking-[0.38em] text-accent/80">Oplex</p>
              <h1 className="mt-5 text-4xl font-light leading-tight tracking-tight md:text-[3.4rem]">{tx("أهلين، شو بدك نعمل؟")}</h1>
              <p className="mt-4 max-w-md text-[16px] font-light leading-relaxed text-muted">{tx("اسألني أي شي: حل، شرح، كتابة، ترجمة، كود، أو بس احكيلي. جرّب مجانًا بدون حساب.")}</p>
              <ul className="mt-10 grid w-full max-w-xl gap-2.5 text-start sm:grid-cols-2">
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

              <div className="nova-rise nova-panel mt-10 w-full max-w-xl px-5 py-4 text-start" style={{ animationDelay: "520ms" }}>
                <p className="flex items-center gap-2 text-[13px] font-light text-muted">
                  <Lock className="size-[14px] text-accent" strokeWidth={1.6} aria-hidden />
                  {tx("بحساب مجاني بتفتح:")}
                </p>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {LOCKED.map(({ icon: Icon, text }) => (
                    <li key={text} className="flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-[12.5px] font-light text-muted">
                      <Icon className="size-[13px]" strokeWidth={1.6} aria-hidden />
                      {tx(text)}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {messages.map((m, mi) => {
            const user = m.role === "user";
            const text = textOf(m);
            if (!text && !(m.id === lastId && busy)) return null;
            const label = mi === 0 || messages[mi - 1].role !== m.role;
            return (
              <div key={m.id} className={`nova-rise flex min-w-0 flex-col gap-3 ${user ? "" : "nova-thread"} ${label ? (mi === 0 ? "" : "mt-11") : "mt-4"}`}>
                {label && (
                  <p className="flex items-baseline gap-2.5">
                    {!user && <span className="nova-mark size-[9px] self-center" aria-hidden />}
                    <span className={`text-[11.5px] font-medium ${user ? "text-faint" : "tracking-[0.3em] text-accent/80"}`}>{user ? tx("أنت") : "Oplex"}</span>
                  </p>
                )}
                {user ? <p className="whitespace-pre-wrap text-[16px] font-light leading-[1.9]">{text}</p> : text ? <TypedMarkdown text={text} live={m.id === lastId && status === "streaming"} /> : null}
              </div>
            );
          })}

          {busy && !lastIsAssistantWithText && <Thinking name="Oplex" />}

          {errorText && (
            <p role="alert" className="nova-rise mt-6 border-s border-danger ps-4 text-sm text-danger">
              {errorText}
            </p>
          )}

          {blocked && !paused && messages.length > 0 && !busy && <GuestWall />}
        </div>
      </div>

      <form onSubmit={onSubmit} className="px-5 pb-4 pt-1 md:px-10 md:pb-7">
        {paused && site?.maintenance && <MaintenanceLock message={site.maintenance.message} until={site.maintenance.until} />}
        <div className={`nova-composer mx-auto max-w-2xl ${paused ? "hidden" : blocked ? "opacity-60" : ""}`}>
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            rows={1}
            maxLength={1500}
            disabled={blocked}
            placeholder={blocked ? tx("سجّل حساب لتكمّل…") : tx("اكتب لـ Oplex…")}
            aria-label={tx("رسالتك")}
            className="block max-h-48 min-h-[3.1rem] w-full resize-none bg-transparent px-5 pb-1 pt-4 text-[15.5px] font-light leading-7 outline-none placeholder:text-faint disabled:cursor-not-allowed [field-sizing:content]"
          />
          <div className="flex items-center justify-between px-3 pb-2.5 pt-0.5">
            <span className={`rounded-full border px-3 py-1 text-[11.5px] font-light tabular-nums transition-colors ${left <= 1 ? "border-accent/40 text-accent" : "border-line text-faint"}`}>
              {left > 0 ? tx("باقي {left} من {limit} رسائل مجانية", { left, limit }) : tx("خلصت الرسائل المجانية")}
            </span>
            {busy ? (
              <button type="button" onClick={stop} aria-label={tx("إيقاف")} className="grid size-9 place-items-center rounded-full border border-line-strong text-muted transition-colors hover:text-foreground">
                <Square className="size-3 fill-current" aria-hidden />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() || blocked}
                aria-label={tx("إرسال")}
                className="grid size-9 place-items-center rounded-full bg-foreground text-background transition-all duration-300 hover:shadow-[0_0_22px_0_rgb(91_124_255/0.45)] disabled:bg-foreground/10 disabled:text-faint disabled:shadow-none"
              >
                <ArrowUp className="size-[17px]" strokeWidth={2.1} aria-hidden />
              </button>
            )}
          </div>
        </div>
        <p className="mx-auto mt-2 max-w-2xl text-center text-[11px] font-light text-faint">
          {tx("Oplex ممكن يغلط. وهاي محادثة بدون حساب — ما بتنحفظ عندنا.")}
        </p>
      </form>
    </div>
  );
}
