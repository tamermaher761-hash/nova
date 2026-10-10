"use client";

import { useEffect } from "react";

export const LOCATION_FLAG = "nova:location";
const EVERY_MS = 5 * 60_000; // while the app is open (browsers don't allow tracking when it's closed)
/** Worse than this (Wi-Fi/IP guesses can be km off) is never sent: it would invent places. Keep in sync with the server. */
const MAX_ACCURACY_M = 200;

const isOn = () => {
  try {
    return localStorage.getItem(LOCATION_FLAG) === "on" && "geolocation" in navigator;
  } catch {
    return false;
  }
};

/** One fresh, high-accuracy fix → server. Resolves when done (or when it gave up) — never rejects. */
export function sendLocationNow(maxAgeMs = 2 * 60_000, timeoutMs = 20_000): Promise<void> {
  if (!isOn()) return Promise.resolve();
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      async (p) => {
        if (p.coords.accuracy <= MAX_ACCURACY_M)
          await fetch("/api/location", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ lat: +p.coords.latitude.toFixed(5), lon: +p.coords.longitude.toFixed(5), accuracy: Math.round(p.coords.accuracy) }), // ~1 m
          }).catch(() => undefined);
        resolve();
      },
      () => resolve(),
      { enableHighAccuracy: true, maximumAge: maxAgeMs, timeout: timeoutMs },
    );
  });
}

/** Asking where they are → refresh the position BEFORE the message is sent, so the answer isn't minutes old. */
export const WHERE_AM_I = /(وين (انا|أنا|اني|إني|موجود|واقف)|موقعي|مكاني|أقرب|اقرب|حولي|حوالي|قريب (مني|من هون)|جنبي|near me|nearest)/;

/** Send the latest position while the app is open — only after the user turned location on. */
export function LocationSync() {
  useEffect(() => {
    if (!isOn()) return;
    void sendLocationNow();
    const t = setInterval(() => void sendLocationNow(), EVERY_MS);
    const onVisible = () => document.visibilityState === "visible" && void sendLocationNow(); // app brought back to the front
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return null;
}
