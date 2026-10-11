"use client";

import { useEffect, useSyncExternalStore } from "react";

export type SiteNotice = {
  text: string | null;
  maintenance: { message: string; until: string | null; /** an admin can keep using the app */ bypass: boolean } | null;
  /** Pages closed one by one (see maintenance-pages.ts). */
  pages?: { keys: string[]; message: string; bypass: boolean } | null;
};

// Shared by the banner, the chat and the guest chat: one request, refreshed now and then (maintenance can start while someone is chatting).
let current: SiteNotice | null = null;
let loadedAt = 0;
let inflight = false;
const listeners = new Set<() => void>();

function load() {
  if (inflight) return;
  inflight = true;
  void fetch("/api/announcement", { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<SiteNotice>) : null))
    .then((j) => {
      if (j) {
        current = j;
        loadedAt = Date.now();
        listeners.forEach((l) => l());
      }
    })
    .catch(() => undefined)
    .finally(() => {
      inflight = false;
    });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useSiteNotice() {
  const data = useSyncExternalStore(subscribe, () => current, () => null);
  useEffect(() => {
    if (!current || Date.now() - loadedAt > 20_000) load();
    const t = setInterval(load, 60_000); // notice a maintenance switch without a reload
    return () => clearInterval(t);
  }, []);
  return data;
}

/** Called when the server answers «maintenance» to a message: show the lock right away. */
export const refreshSiteNotice = () => load();
