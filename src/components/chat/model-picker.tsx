"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, ChevronDown, Lock } from "lucide-react";
import { useT } from "@/lib/i18n/client";

/** Which Oplex answers the next messages: the quick one, or Oplex Pro (thinks longer; for Pro subscribers). Remembered in this browser. */
export type ChatModel = "oplex" | "pro";
const KEY = "nova:model";
const listeners = new Set<() => void>();
let current: ChatModel | null = null;

function read(): ChatModel {
  if (current) return current;
  try {
    current = localStorage.getItem(KEY) === "pro" ? "pro" : "oplex";
  } catch {
    current = "oplex";
  }
  return current;
}
export function setChatModel(m: ChatModel) {
  current = m;
  try {
    localStorage.setItem(KEY, m);
  } catch {
    /* private mode: it just resets next time */
  }
  listeners.forEach((l) => l());
}
export const useChatModel = (): ChatModel => useSyncExternalStore((fn) => (listeners.add(fn), () => listeners.delete(fn)), read, () => "oplex");

/** A small selector in the composer: «Oplex ▾» → Oplex · Oplex Pro (locked with a way to upgrade for people on the free plan). */
export function ModelPicker({ isPro, disabled }: { isPro: boolean; disabled?: boolean }) {
  const t = useT();
  const stored = useChatModel();
  const model: ChatModel = stored === "pro" && !isPro ? "oplex" : stored; // a free person never sends «pro», even if it was saved earlier
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const item = (id: ChatModel, name: string, hint: string, locked: boolean) => {
    const body = (
      <>
        <span className="min-w-0 flex-1 text-start">
          <span className="flex items-center gap-2 text-[14px]">
            {name}
            {id === "pro" && <span className="rounded-full border border-accent/40 px-1.5 py-px text-[9.5px] tracking-wider text-accent">PRO</span>}
          </span>
          <span className="mt-0.5 block text-[12px] font-light leading-snug text-muted">{hint}</span>
        </span>
        {locked ? <Lock className="size-[14px] shrink-0 text-faint" strokeWidth={1.6} aria-hidden /> : model === id ? <Check className="size-[15px] shrink-0 text-accent" strokeWidth={2} aria-hidden /> : null}
      </>
    );
    const cls = "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-foreground/[0.05]";
    return locked ? (
      <Link key={id} href="/pricing" role="menuitem" className={cls}>
        {body}
      </Link>
    ) : (
      <button
        key={id}
        type="button"
        role="menuitemradio"
        aria-checked={model === id}
        className={cls}
        onClick={() => {
          setChatModel(id);
          setOpen(false);
        }}
      >
        {body}
      </button>
    );
  };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        title={t("اختر الموديل")}
        className="flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-light text-muted transition-colors hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-40"
      >
        <span className={model === "pro" ? "text-accent" : ""}>{model === "pro" ? "Oplex Pro" : "Oplex"}</span>
        <ChevronDown className={`size-3.5 transition-transform duration-200 ${open ? "rotate-180" : ""}`} strokeWidth={1.8} aria-hidden />
      </button>
      {open && (
        <div role="menu" aria-label={t("اختر الموديل")} className="nova-fade absolute bottom-full start-0 z-30 mb-2 w-72 max-w-[85vw] rounded-2xl border border-line-strong bg-surface p-1.5 shadow-lg">
          {item("oplex", "Oplex", t("سريع وذكي لكل يوم."), false)}
          {item("pro", "Oplex Pro", isPro ? t("بيفكّر أعمق وبيجاوب أدق. بياخد رصيد أكتر (+1).") : t("بيفكّر أعمق وبيجاوب أدق. لمشتركي Pro."), !isPro)}
        </div>
      )}
    </div>
  );
}
