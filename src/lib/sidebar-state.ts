"use client";

import { useSyncExternalStore } from "react";

/** Is the sidebar minimised to a thin icon rail? Remembered on this device. */
const KEY = "nova:sidebar";
const listeners = new Set<() => void>();

const read = () => {
  try {
    return localStorage.getItem(KEY) === "min";
  } catch {
    return false;
  }
};
let current: boolean | null = null;
const get = () => (current ??= read());

export function setSidebarMini(mini: boolean) {
  current = mini;
  try {
    localStorage.setItem(KEY, mini ? "min" : "full");
  } catch {}
  listeners.forEach((l) => l());
}

export const toggleSidebar = () => setSidebarMini(!get());

export function useSidebarMini(): boolean {
  return useSyncExternalStore((fn) => (listeners.add(fn), () => listeners.delete(fn)), get, () => false);
}
