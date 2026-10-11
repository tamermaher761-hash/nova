"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect } from "react";
import { MessageCircle, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Search, SquarePen } from "lucide-react";
import { NAV_ITEMS } from "./nav-items";
import { markStyle, useAssistantName } from "@/lib/assistant-name";
import { ChatList, useNewChat } from "@/components/chat/chat-list";
import { SidebarCredits } from "@/components/billing/sidebar-credits";
import { setSidebarMini, toggleSidebar, useSidebarMini } from "@/lib/sidebar-state";
import { useLocale, useT } from "@/lib/i18n/client";

function useIsActive() {
  const pathname = usePathname();
  return (href: string) => pathname === href || pathname.startsWith(`${href}/`);
}

type IsActive = (href: string) => boolean;
const none: IsActive = () => false;

/*
 * usePathname() is request data under Cache Components, so the active-state
 * version renders inside <Suspense>; the fallback is the same nav without
 * highlighting (identical layout → no shift).
 */
export function Sidebar() {
  return (
    <Suspense fallback={<SidebarView isActive={none} />}>
      <SidebarActive />
    </Suspense>
  );
}
function SidebarActive() {
  return <SidebarView isActive={useIsActive()} />;
}

export function BottomNav() {
  return (
    <Suspense fallback={<BottomNavView isActive={none} />}>
      <BottomNavActive />
    </Suspense>
  );
}
function BottomNavActive() {
  return <BottomNavView isActive={useIsActive()} />;
}

/**
 * Desktop / tablet. Top to bottom: the wordmark (+ fold button) · new chat, search and the chats · your tools · about you.
 * Minimised, the same order as a thin rail of icons. (The profile and notifications live in the top-left corner, not here.)
 */
function SidebarView({ isActive }: { isActive: IsActive }) {
  const t = useT();
  const bot = useAssistantName();
  const mini = useSidebarMini();
  const ltr = useLocale() === "en"; // the sidebar sits on the left in English, on the right in Arabic
  const FoldOpen = ltr ? PanelLeftOpen : PanelRightOpen;
  const FoldClose = ltr ? PanelLeftClose : PanelRightClose;
  const newChat = useNewChat();
  const all = NAV_ITEMS.filter((i) => !i.soon && i.href !== "/chat" && i.href !== "/settings");
  const tools = all.filter((i) => !i.desktopOnly); // tasks · calendar · goals
  const about = all.filter((i) => i.desktopOnly); // memory · usage

  // Ctrl/⌘ + B folds and unfolds the sidebar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const link = (href: string, label: string, Icon: (typeof NAV_ITEMS)[number]["icon"]) => (
    <Link
      key={href}
      href={href}
      title={mini ? t(label) : undefined}
      aria-label={mini ? t(label) : undefined}
      aria-current={isActive(href) ? "page" : undefined}
      className={`group relative flex items-center rounded-lg text-[13.5px] font-light text-muted transition-colors duration-200 hover:bg-foreground/[0.04] hover:text-foreground aria-[current=page]:bg-foreground/[0.06] aria-[current=page]:text-foreground ${mini ? "size-9 justify-center self-center" : "h-9 gap-3 px-3"}`}
    >
      <span aria-hidden className="absolute inset-y-2 start-0 w-[2px] rounded-full bg-accent opacity-0 transition-opacity duration-300 group-aria-[current=page]:opacity-100" />
      <Icon className={`transition-colors group-aria-[current=page]:text-accent ${mini ? "size-[17px]" : "size-[16px]"}`} strokeWidth={1.5} aria-hidden />
      {!mini && t(label)}
    </Link>
  );
  const tile = (href: string, label: string, Icon: (typeof NAV_ITEMS)[number]["icon"]) => (
    <Link
      key={href}
      href={href}
      aria-current={isActive(href) ? "page" : undefined}
      className="group flex h-9 items-center gap-2 rounded-lg px-2.5 text-[13px] font-light text-muted transition-colors duration-200 hover:bg-foreground/[0.04] hover:text-foreground aria-[current=page]:bg-accent/[0.1] aria-[current=page]:text-foreground"
    >
      <Icon className="size-[15px] shrink-0 transition-colors group-aria-[current=page]:text-accent" strokeWidth={1.5} aria-hidden />
      <span className="truncate">{t(label)}</span>
    </Link>
  );
  const iconBtn = (label: string, onClick: () => void, Icon: typeof Search) => (
    <button key={label} type="button" onClick={onClick} title={t(label)} aria-label={t(label)} className="grid size-9 place-items-center self-center rounded-lg text-muted transition-colors duration-200 hover:bg-foreground/[0.04] hover:text-foreground">
      <Icon className="size-[17px]" strokeWidth={1.5} aria-hidden />
    </button>
  );
  const toggle = (
    <button
      type="button"
      onClick={toggleSidebar}
      title={mini ? t("وسّع الشريط (Ctrl+B)") : t("صغّر الشريط (Ctrl+B)")}
      aria-label={mini ? t("وسّع الشريط الجانبي") : t("صغّر الشريط الجانبي")}
      aria-expanded={!mini}
      className="grid size-8 shrink-0 place-items-center rounded-lg text-faint transition-colors duration-200 hover:bg-foreground/[0.04] hover:text-foreground"
    >
      {mini ? <FoldOpen className="size-[17px]" strokeWidth={1.5} aria-hidden /> : <FoldClose className="size-[17px]" strokeWidth={1.5} aria-hidden />}
    </button>
  );

  return (
    <aside className={`sticky top-0 hidden h-dvh shrink-0 flex-col border-e border-line bg-[linear-gradient(to_bottom,rgb(255_255_255/0.012),transparent_30%)] overflow-hidden pb-4 pt-5 transition-[width,padding] duration-[380ms] ease-[cubic-bezier(0.32,0.72,0,1)] md:flex ${mini ? "w-16 px-3" : "w-64 px-3.5"}`}>
      {mini ? (
        <div className="nova-stagger flex min-h-0 w-10 shrink-0 flex-1 flex-col items-center gap-1">
          {toggle}
          <Link href="/chat" title={bot} aria-label={bot} className="my-2 grid size-9 place-items-center rounded-lg transition-colors hover:bg-foreground/[0.04]">
            <span className="nova-mark size-3" aria-hidden />
          </Link>
          {iconBtn(t("محادثة جديدة"), () => void newChat(), SquarePen)}
          {iconBtn(t("بحث بالمحادثات"), () => setSidebarMini(false), Search)}
          {link("/chat", t("المحادثات"), MessageCircle)}
          <div className="my-2 h-px w-6 bg-line" />
          {tools.map(({ href, label, icon }) => link(href, label, icon))}
          <div className="mt-auto flex flex-col items-center gap-1 border-t border-line pt-3">{about.map(({ href, label, icon }) => link(href, label, icon))}</div>
        </div>
      ) : (
        <div className="nova-stagger flex min-h-0 w-[14.5rem] shrink-0 flex-1 flex-col">
          <div className="mb-5 flex h-9 items-center justify-between px-2.5">
            <Link href="/chat" style={markStyle(bot)} className="flex min-w-0 items-center gap-3 text-[15px] font-medium tracking-[0.38em] text-foreground" aria-label={bot}>
              <span className="nova-mark size-2.5" aria-hidden />
              <span className="truncate">{bot}</span>
            </Link>
            {toggle}
          </div>
          <div className="flex min-h-0 flex-1 flex-col">
            <Suspense fallback={null}>
              <ChatList />
            </Suspense>
          </div>
          <div className="mt-3 border-t border-line pt-3">
            <p className="mb-1.5 px-2 text-[11px] font-medium tracking-wide text-faint">{t("مساحتي")}</p>
            <nav className="grid grid-cols-2 gap-1" aria-label={t("مساحتي")}>
              {[...tools, ...about].map(({ href, label, icon }) => tile(href, label, icon))}
            </nav>
          </div>
          <div className="mt-3">
            <SidebarCredits />
          </div>
        </div>
      )}
    </aside>
  );
}

/** Phone: thin bottom bar, hairline icons, a single accent dot for where you are. */
function BottomNavView({ isActive }: { isActive: IsActive }) {
  const t = useT();
  const bot = useAssistantName();
  return (
    <nav
      aria-label={t("التنقل الرئيسي")}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-background/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
    >
      <ul className="grid grid-flow-col auto-cols-fr">
        {NAV_ITEMS.filter((i) => !i.desktopOnly && !i.soon).map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={isActive(href) ? "page" : undefined}
              className="group flex h-16 flex-col items-center justify-center gap-1.5 text-[11px] text-faint transition-colors duration-300 aria-[current=page]:text-foreground"
            >
              <Icon className="size-[19px]" strokeWidth={1.4} aria-hidden />
              <span className="flex max-w-full items-center gap-1 truncate">
                {href === "/chat" ? bot : t(label)}
              </span>
              <span className="size-1 rounded-full bg-transparent transition-colors duration-300 group-aria-[current=page]:bg-accent" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
