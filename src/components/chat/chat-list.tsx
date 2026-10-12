"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Check, Ghost, Pencil, Pin, PinOff, Plus, Search, Trash2, X } from "lucide-react";
import { useT } from "@/lib/i18n/client";

type Item = { id: string; title: string | null; updatedAt: string; snippet?: string; pinned?: boolean };

/** Tell every open ChatList to reload (after a first message names a chat, a rename, a delete…). */
export const refreshChats = () => window.dispatchEvent(new Event("nova:chats"));

const bucket = (iso: string) => { const days = Math.round((new Date(new Date().toDateString()).getTime() - new Date(new Date(iso).toDateString()).getTime()) / 86_400_000); return days <= 0 ? "اليوم" : days === 1 ? "أمس" : days < 8 ? "آخر 7 أيام" : "أقدم"; };

const groupOf = (c: Item) => (c.pinned ? "مثبّتة" : bucket(c.updatedAt));

/** Start a new chat and open it (shared by the full list and the minimised rail). */
export function useNewChat(onNavigate?: () => void) {
  const router = useRouter();
  return useCallback(async (o: { incognito?: boolean } = {}) => {
    // fade the current chat out, swap, fade the new one in (the CSS is on [data-chat-surface])
    const root = document.documentElement;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!calm) root.dataset.chatFade = "out";
    const [r] = await Promise.all([fetch("/api/conversations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ incognito: o.incognito === true }) }).catch(() => null), new Promise((ok) => setTimeout(ok, calm ? 0 : 260))]);
    if (!r?.ok) {
      delete root.dataset.chatFade;
      return;
    }
    const { id } = (await r.json()) as { id: string };
    onNavigate?.();
    router.push(`/chat/${id}`);
    refreshChats();
    setTimeout(() => delete root.dataset.chatFade, 420); // the new chat is on screen by now → fade it in
  }, [router, onNavigate]);
}

/** The chats list: new chat, search (titles AND messages), rename, delete. Used in the sidebar and in the phone drawer. */
export function ChatList({ onNavigate }: { onNavigate?: () => void }) {
  const tx = useT();
  const router = useRouter();
  const pathname = usePathname();
  const [items, setItems] = useState<Item[] | null>(null);
  const [q, setQ] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async (query: string) => {
    const mine = ++seq.current;
    const res = await fetch(`/api/conversations${query ? `?q=${encodeURIComponent(query)}` : ""}`, { cache: "no-store" }).catch(() => null);
    if (!res?.ok || mine !== seq.current) return;
    setItems(((await res.json()) as { conversations: Item[] }).conversations);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(q.trim()), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [q, load, pathname]);
  useEffect(() => {
    const again = () => void load(q.trim());
    window.addEventListener("nova:chats", again);
    return () => window.removeEventListener("nova:chats", again);
  }, [q, load]);

  const activeId = pathname.startsWith("/chat/") ? pathname.split("/")[2] : pathname === "/chat" ? items?.[0]?.id : undefined;

  const newChat = useNewChat(onNavigate);
  const saveRename = async () => {
    if (!renaming?.title.trim()) return setRenaming(null);
    const { id, title } = renaming;
    setItems((cur) => cur?.map((c) => (c.id === id ? { ...c, title } : c)) ?? cur); // the new name is there before the server answers
    setRenaming(null);
    const r = await fetch(`/api/conversations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) }).catch(() => null);
    if (!r?.ok) void load(q.trim()); // it did not save: show the real list again
    else refreshChats();
  };
  const togglePin = async (c: Item) => {
    setItems((cur) => cur?.map((x) => (x.id === c.id ? { ...x, pinned: !c.pinned } : x)) ?? cur);
    const r = await fetch(`/api/conversations/${c.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pinned: !c.pinned }) }).catch(() => null);
    if (!r?.ok) void load(q.trim());
    else refreshChats();
  };
  const remove = async (id: string) => {
    setConfirmDelete(null);
    setItems((cur) => cur?.filter((c) => c.id !== id) ?? cur); // gone from the list at once
    if (id === activeId) router.push("/chat");
    const r = await fetch(`/api/conversations/${id}`, { method: "DELETE" }).catch(() => null);
    if (!r?.ok) void load(q.trim()); // it did not delete: it comes back
    else refreshChats();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <button
        type="button"
        onClick={() => void newChat()}
        className="mb-2.5 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-accent/25 bg-accent/[0.07] text-[13.5px] font-light text-foreground transition-[background-color,border-color,transform] duration-200 hover:border-accent/50 hover:bg-accent/[0.13] active:scale-[0.985]"
      >
        <Plus className="size-[15px] text-accent" strokeWidth={1.8} aria-hidden />
        {tx("محادثة جديدة")}
      </button>
      <button
        type="button"
        onClick={() => void newChat({ incognito: true })}
        title={tx("ما بتنحفظ، ما بتنتذكّر، وبتنمسح لحالها")}
        className="mb-2.5 flex h-9 w-full items-center justify-center gap-2 rounded-xl border border-line text-[13px] font-light text-muted transition-colors hover:border-line-strong hover:text-foreground"
      >
        <Ghost className="size-[15px]" strokeWidth={1.6} aria-hidden />
        {tx("محادثة مخفية")}
      </button>

      <div className="relative mb-4">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-[14px] -translate-y-1/2 text-faint" strokeWidth={1.7} aria-hidden />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setQ("")}
          placeholder={tx("بحث")}
          aria-label={tx("ابحث بالمحادثات")}
          className="h-9 w-full rounded-xl border border-transparent bg-foreground/[0.04] ps-9 pe-3 text-[13px] font-light outline-none transition-colors placeholder:text-faint focus:border-line-strong focus:bg-foreground/[0.06]"
        />
      </div>

      <p className="mb-1.5 px-2 text-[11px] font-medium tracking-wide text-faint">{tx("محادثاتك")}</p>
      <ul className="nova-scroll nova-edges -me-2 min-h-0 flex-1 overflow-y-auto pe-2 pt-3">
        {items?.length === 0 && <li className="px-1 py-2 text-[12.5px] font-light text-faint">{q ? tx("ما لقيت شي.") : tx("لسا ما في محادثات.")}</li>}
        {items?.map((c, i) => {
          const active = c.id === activeId;
          const group = q ? "" : groupOf(c);
          const heading = group && group !== (i > 0 ? groupOf(items[i - 1]) : "") ? <li aria-hidden className="px-1 pb-1 pt-4 text-[11px] font-medium text-faint first:pt-0">{tx(group)}</li> : null;
          if (renaming?.id === c.id)
            return (
              <li key={c.id} className="flex items-center gap-1 py-1">
                <input
                  autoFocus
                  value={renaming.title}
                  onChange={(e) => setRenaming({ id: c.id, title: e.target.value })}
                  onKeyDown={(e) => (e.key === "Enter" ? void saveRename() : e.key === "Escape" ? setRenaming(null) : undefined)}
                  maxLength={80}
                  aria-label={tx("اسم المحادثة")}
                  className="h-8 min-w-0 flex-1 rounded-md border border-line-strong bg-transparent px-2 text-[13px] outline-none"
                />
                <button type="button" onClick={saveRename} aria-label={tx("حفظ")} className="grid size-7 place-items-center text-accent">
                  <Check className="size-4" aria-hidden />
                </button>
                <button type="button" onClick={() => setRenaming(null)} aria-label={tx("إلغاء")} className="grid size-7 place-items-center text-faint">
                  <X className="size-4" aria-hidden />
                </button>
              </li>
            );
          return (
            <Fragment key={c.id}>{heading}<li className="group/chat relative">
              <Link
                href={`/chat/${c.id}`}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className="group/link relative block rounded-lg px-3 py-1.5 transition-colors duration-200 hover:bg-foreground/[0.04] aria-[current=page]:bg-foreground/[0.06]"
              >
                <span aria-hidden className="absolute inset-y-2 start-0 w-[2px] rounded-full bg-accent opacity-0 transition-opacity duration-300 group-aria-[current=page]/link:opacity-100" />
                <span className="block truncate text-[13.5px] font-light text-muted group-hover/chat:text-foreground group-aria-[current=page]/link:text-foreground">{c.pinned && <Pin className="me-1.5 inline size-[11px] -translate-y-px text-accent/70" strokeWidth={1.8} aria-hidden />}{c.title ?? tx("محادثة جديدة")}</span>
                {c.snippet && <span className="block truncate text-[11.5px] font-light text-faint">{c.snippet}</span>}
              </Link>
              <div className="absolute end-0 top-1/2 hidden -translate-y-1/2 items-center rounded-md bg-background pe-0.5 group-focus-within/chat:flex group-hover/chat:flex">
                {confirmDelete === c.id ? (
                  <>
                    <button type="button" onClick={() => remove(c.id)} className="px-1.5 text-[12px] text-danger">
                      {tx("احذف")}
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(null)} className="px-1.5 text-[12px] text-muted">
                      {tx("لا")}
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={() => void togglePin(c)} aria-label={c.pinned ? tx("ألغِ التثبيت") : tx("ثبّت المحادثة")} title={c.pinned ? tx("ألغِ التثبيت") : tx("ثبّت")} className="grid size-6 place-items-center text-faint hover:text-accent">
                      {c.pinned ? <PinOff className="size-[13px]" strokeWidth={1.7} aria-hidden /> : <Pin className="size-[13px]" strokeWidth={1.7} aria-hidden />}
                    </button>
                    <button type="button" onClick={() => setRenaming({ id: c.id, title: c.title ?? "" })} aria-label={tx("تغيير الاسم")} title={tx("تغيير الاسم")} className="grid size-6 place-items-center text-faint hover:text-foreground">
                      <Pencil className="size-[13px]" strokeWidth={1.7} aria-hidden />
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(c.id)} aria-label={tx("حذف المحادثة")} title={tx("حذف")} className="grid size-6 place-items-center text-faint hover:text-danger">
                      <Trash2 className="size-[13px]" strokeWidth={1.7} aria-hidden />
                    </button>
                  </>
                )}
              </div>
            </li></Fragment>
          );
        })}
      </ul>
    </div>
  );
}
