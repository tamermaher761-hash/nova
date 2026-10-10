"use client";

/**
 * Tiny global store for the in-app inbox, fed by one poller (NotificationPoller).
 * Bells read it with useSyncExternalStore; the chat listens for "nova:new" to
 * fetch proactive messages immediately.
 */
export type InboxItem = { id: string; title: string; body: string; url: string | null; createdAt: string; readAt: string | null };
type State = { unread: number; items: InboxItem[] };

const EMPTY: State = { unread: 0, items: [] }; // stable reference (required by useSyncExternalStore)
let state: State = EMPTY;
const listeners = new Set<() => void>();

export const inboxStore = {
  get: () => state,
  server: (): State => EMPTY,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  set(next: State) {
    state = next;
    listeners.forEach((l) => l());
  },
};
