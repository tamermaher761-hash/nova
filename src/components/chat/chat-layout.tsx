"use client";

import { useState, type ReactNode } from "react";
import { Download, Menu, MoreHorizontal, Trash2, X } from "lucide-react";
import { deleteChatAction } from "@/server/actions/chat";
import { markStyle, useAssistantName } from "@/lib/assistant-name";
import { useMenu } from "@/lib/menu";
import { HeaderCluster } from "@/components/shell/header-cluster";
import { ChatList } from "./chat-list";
import { useT } from "@/lib/i18n/client";
import { ProIntro } from "@/components/billing/pro-intro";
import { ProOutro } from "@/components/billing/pro-outro";

/** One chat: a slim header (chats on a phone, the chat's own menu, notifications and profile) over the conversation. */
export function ChatLayout({ hasMessages, conversationId, children }: { hasMessages: boolean; conversationId: string; children: ReactNode }) {
  const t = useT();
  const bot = useAssistantName();
  const { ref, menu } = useMenu();
  const [confirming, setConfirming] = useState(false);
  const [drawer, setDrawer] = useState(false);
  return (
    <div className="nova-fade flex h-[calc(100dvh-4rem-env(safe-area-inset-bottom))] flex-col md:h-dvh">
      <ProIntro />
      <ProOutro />
      <header data-keep className="relative z-30 flex h-14 shrink-0 items-center gap-3 border-b border-line/50 bg-background/70 px-5 backdrop-blur-xl md:px-8">
        <button type="button" onClick={() => setDrawer(true)} aria-label={t("المحادثات")} className="grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-foreground/[0.05] hover:text-foreground md:hidden">
          <Menu className="size-[18px]" strokeWidth={1.6} aria-hidden />
        </button>
        <p style={markStyle(bot)} className="flex items-center gap-2.5 text-[12.5px] font-medium tracking-[0.38em] text-muted md:hidden">
          <span className="nova-mark size-2" aria-hidden />
          {bot}
        </p>
        <div className="flex-1" />

        {hasMessages && (
          <div ref={ref} className="relative">
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
                menu.toggle();
              }}
              aria-label={t("خيارات المحادثة")}
              aria-haspopup="menu"
              aria-expanded={menu.isOpen}
              className={`grid size-9 place-items-center rounded-full border transition-colors duration-200 ${menu.isOpen ? "border-accent/50 text-accent" : "border-line text-muted hover:border-line-strong hover:text-foreground"}`}
            >
              <MoreHorizontal className="size-[17px]" strokeWidth={1.6} aria-hidden />
            </button>
            {menu.mounted && (
              <div role="menu" className={`${menu.closing ? "nova-menu-out" : "nova-menu-in"} absolute start-0 top-11 z-50 w-56 overflow-hidden rounded-xl border border-line bg-surface shadow-lg`}>
                {confirming ? (
                  <form action={deleteChatAction.bind(null, conversationId)} className="p-4">
                    <p className="text-[13.5px] text-muted">{t("تحذف هالمحادثة؟")}</p>
                    <div className="mt-3 flex items-center gap-4 text-[13.5px]">
                      <button type="submit" className="text-danger transition-opacity hover:opacity-80">
                        {t("احذف")}
                      </button>
                      <button type="button" onClick={() => setConfirming(false)} className="text-muted transition-colors hover:text-foreground">
                        {t("لا")}
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        window.dispatchEvent(new Event("nova:export"));
                        menu.close();
                      }}
                      className="flex h-11 w-full items-center gap-3 px-4 text-start text-[14px] font-light text-muted transition-colors hover:bg-foreground/[0.04] hover:text-foreground"
                    >
                      <Download className="size-[16px]" strokeWidth={1.5} aria-hidden />
                      {t("تصدير المحادثة")}
                    </button>
                    <button type="button" role="menuitem" onClick={() => setConfirming(true)} className="flex h-11 w-full items-center gap-3 border-t border-line px-4 text-start text-[14px] font-light text-muted transition-colors hover:bg-foreground/[0.04] hover:text-danger">
                      <Trash2 className="size-[16px]" strokeWidth={1.5} aria-hidden />
                      {t("حذف المحادثة")}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
        <HeaderCluster />
      </header>
      <div data-chat-surface className="min-h-0 flex-1">{children}</div>

      {drawer && (
        <div className="nova-fade fixed inset-0 z-50 flex flex-col bg-background px-6 pb-8 pt-5 md:hidden" role="dialog" aria-modal="true" aria-label={t("المحادثات")}>
          <div className="mb-4 flex items-center justify-between">
            <p style={markStyle(bot)} className="text-[13px] font-medium tracking-[0.38em] text-foreground">
              {bot}
            </p>
            <button type="button" onClick={() => setDrawer(false)} aria-label={t("إغلاق")} className="grid size-8 place-items-center text-muted">
              <X className="size-5" strokeWidth={1.6} aria-hidden />
            </button>
          </div>
          <ChatList onNavigate={() => setDrawer(false)} />
        </div>
      )}
    </div>
  );
}
