"use client";

import { useEffect } from "react";

/** Registers the service worker and turns its "push arrived" pings into an instant inbox refresh. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((e) => console.warn("[sw] register failed", e));
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === "nova:push") window.dispatchEvent(new CustomEvent("nova:refresh"));
    };
    navigator.serviceWorker.addEventListener("message", onMsg);
    return () => navigator.serviceWorker.removeEventListener("message", onMsg);
  }, []);
  return null;
}

/** True when this browser already receives Oplex push notifications. */
export async function hasPushSubscription() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return false;
  const reg = await navigator.serviceWorker.getRegistration();
  return !!(await reg?.pushManager.getSubscription());
}
