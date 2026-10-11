"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { T } from "@/lib/i18n/translate";

export type BillingStatus = {
  plan: "FREE" | "PRO";
  planName: string;
  proUntil: string | null;
  dailyLimit: number;
  usedToday: number;
  dailyLeft: number;
  packCredits: number;
  totalLeft: number;
  resetsAt: string;
  maxPhotos: number;
  activity: boolean;
  proIntro: boolean;
  proEnded: boolean;
};
export type BillingRequest = { id: string; kind: string; credits: number; label: string; amountUsd: number; status: "PENDING" | "APPROVED" | "REJECTED"; createdAt: string };
export type PayInfo = { url: string | null; instructions: string | null; contact: string | null };
type Data = { status: BillingStatus; requests: BillingRequest[]; pay: PayInfo };

// One shared copy for every credit display on the page, and one request at a time (the header, the settings and the chat all ask).
let current: Data | null = null;
let loadedAt = 0;
let inflight: Promise<void> | null = null;
let again = false;
const listeners = new Set<() => void>();

function load() {
  if (inflight) {
    again = true; // something changed while loading: load once more when done
    return;
  }
  inflight = fetch("/api/billing/status", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((j: Data | null) => {
      if (j) {
        current = j;
        loadedAt = Date.now();
        listeners.forEach((l) => l());
      }
    })
    .catch(() => undefined)
    .finally(() => {
      inflight = null;
      if (again) {
        again = false;
        load();
      }
    });
}

if (typeof window !== "undefined") window.addEventListener("nova:billing", load);

/** Tell every credit display to reload (after a message was sent or a request was made). */
export const refreshBilling = () => window.dispatchEvent(new Event("nova:billing"));

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** The person's plan and credits, kept fresh: loaded once, and again whenever something spends or adds credits. */
export function useBilling() {
  const data = useSyncExternalStore(subscribe, () => current, () => null);
  useEffect(() => {
    if (!current || Date.now() - loadedAt > 30_000) load(); // also drops a previous person's numbers after a sign-out/in
  }, []);
  return data;
}

export const untilText = (iso: string, t: T) => {
  const ms = new Date(iso).getTime() - Date.now();
  const h = Math.max(1, Math.round(ms / 3_600_000));
  return h >= 24 ? t("{n} يوم", { n: Math.round(h / 24) }) : t("{n} ساعة", { n: h });
};
