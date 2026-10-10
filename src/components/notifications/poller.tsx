"use client";

import { useEffect, useRef } from "react";
import { inboxStore, type InboxItem } from "./store";
import { hasPushSubscription } from "@/components/pwa/sw-register";

const INTERVAL_MS = 30_000;

/** Polls the inbox; shows a browser notification for new items when the tab isn't focused. */
export function NotificationPoller() {
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    let stopped = false;
    async function poll() {
      try {
        const res = await fetch("/api/notifications", { cache: "no-store" });
        if (!res.ok) return;
        const data: { unread: number; items: InboxItem[] } = await res.json();
        if (stopped) return;
        const fresh = seen.current ? data.items.filter((i) => !seen.current!.has(i.id) && !i.readAt) : [];
        seen.current = new Set(data.items.map((i) => i.id));
        inboxStore.set(data);
        if (fresh.length) {
          window.dispatchEvent(new CustomEvent("nova:new"));
          // With Web Push on, the service worker already shows the notification — don't double it.
          if (document.visibilityState !== "visible" && "Notification" in window && Notification.permission === "granted" && !(await hasPushSubscription())) {
            for (const n of fresh.slice(0, 3)) {
              const note = new Notification(n.title, { body: n.body, tag: n.id, icon: "/favicon.ico" });
              note.onclick = () => {
                window.focus();
                if (n.url) window.location.href = n.url;
              };
            }
          }
        }
      } catch {
        /* offline — try again next tick */
      }
    }
    poll();
    const t = setInterval(poll, INTERVAL_MS);
    const onFocus = () => poll();
    window.addEventListener("focus", onFocus);
    window.addEventListener("nova:refresh", onFocus); // a push just arrived
    return () => {
      stopped = true;
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("nova:refresh", onFocus);
    };
  }, []);

  return null;
}
