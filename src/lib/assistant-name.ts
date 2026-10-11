"use client";

import { useEffect, useSyncExternalStore } from "react";

/** What the user calls their AI. Cached in localStorage so it shows instantly; refreshed from the server once per page load. */
const KEY = "nova:assistant-name";
const listeners = new Set<() => void>();
let loaded = false;

const read = () => {
  try {
    return localStorage.getItem(KEY) || "Oplex";
  } catch {
    return "Oplex";
  }
};
let current: string | null = null;
const get = () => (current ??= read());

export function setAssistantName(name: string | null) {
  current = name?.trim() || "Oplex";
  try {
    localStorage.setItem(KEY, current);
  } catch {}
  listeners.forEach((l) => l());
}

export function useAssistantName(): string {
  useEffect(() => {
    if (loaded) return;
    loaded = true;
    void fetch("/api/assistant", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { name: string | null } | null) => j && setAssistantName(j.name))
      .catch(() => undefined);
  }, []);
  return useSyncExternalStore((fn) => (listeners.add(fn), () => listeners.delete(fn)), get, () => "Oplex");
}

/** Wide letter-spacing suits «Oplex» but breaks Arabic letters apart — an Arabic name keeps its normal spacing. */
export const markStyle = (name: string) => (/[؀-ۿ]/.test(name) ? { letterSpacing: "normal" } : undefined);
