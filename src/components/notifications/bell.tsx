"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { useMenu } from "@/lib/menu";
import { DateTime } from "luxon";
import { inboxStore } from "./store";
import { useLocale, useT } from "@/lib/i18n/client";

export function NotificationBell() {
  const t = useT();
  const locale = useLocale();
  const { unread, items } = useSyncExternalStore(inboxStore.subscribe, inboxStore.get, inboxStore.server);
  const { ref, menu } = useMenu();
  const [pos, setPos] = useState({ top: 56, left: 8 });
  const toggle = async () => {
    const next = !menu.isOpen;
    const r = ref.current?.getBoundingClientRect();
    if (r) {
      const w = Math.min(320, window.innerWidth - 16);
      setPos({ top: r.bottom + 8, left: Math.min(Math.max(8, r.left), window.innerWidth - w - 8) });
    }
    menu.toggle();
    if (next && unread > 0) {
      inboxStore.set({ unread: 0, items: items.map((i) => ({ ...i, readAt: i.readAt ?? new Date().toISOString() })) });
      await fetch("/api/notifications", { method: "POST" }).catch(() => undefined);
    }
  };

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={toggle} aria-label={t("الإشعارات{v1}", { v1: unread ? ` (${unread} جديد)` : "" })} className="relative grid size-9 place-items-center rounded-full text-muted transition-colors hover:text-foreground">
        <Bell className="size-[18px]" strokeWidth={1.4} aria-hidden />
        {unread > 0 && <span className="absolute end-2 top-2 size-1.5 rounded-full bg-accent" />}
      </button>
      {menu.mounted && (
        <div style={{ top: pos.top, left: pos.left }} className={`${menu.closing ? "nova-menu-out" : "nova-menu-in"} fixed z-50 w-80 max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-line bg-surface shadow-lg`}>
          <p className="eyebrow border-b border-line px-5 py-3.5">{t("الإشعارات")}</p>
          {items.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted">{t("ما في إشعارات لسا.")}</p>
          ) : (
            <ul className="nova-scroll max-h-[min(24rem,70dvh)] overflow-y-auto">
              {items.map((n) => (
                <li key={n.id}>
                  <Link href={n.url ?? "/chat"} onClick={() => menu.close()} className="block border-b border-line px-5 py-4 transition-colors last:border-0 hover:bg-raised">
                    <span className="block whitespace-pre-line text-sm">{n.body.split("\n").map((l) => t(l)).join("\n")}</span>
                    <span className="mt-1.5 block text-[11px] text-faint">{DateTime.fromISO(n.createdAt).setLocale(locale).toRelative()}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
