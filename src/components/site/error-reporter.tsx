"use client";

import { useEffect } from "react";

/** Errors that are not the site's fault: browser extensions, the window being resized, a request cancelled by leaving the page… */
const NOISE = /(ResizeObserver loop|Script error|chrome-extension:|moz-extension:|safari-extension:|AbortError|Failed to fetch|NetworkError|Load failed|cancelled|ChunkLoadError|Non-Error promise rejection)/i;
const sent = new Set<string>();

/** Tells the server about an error from this browser (once per kind per page load; the owner sees it in /admin/errors). */
export function reportClientError(message: string, stack?: string, kind: "error" | "rejection" | "boundary" = "error") {
  const msg = String(message || "").slice(0, 400);
  if (!msg || NOISE.test(msg) || NOISE.test(stack ?? "") || sent.has(msg) || sent.size > 20) return;
  sent.add(msg);
  try {
    void fetch("/api/client-error", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: msg, stack: stack?.slice(0, 2500), path: location.pathname, kind }), keepalive: true }).catch(() => undefined);
  } catch {
    /* reporting must never cause another error */
  }
}

export function ErrorReporter() {
  useEffect(() => {
    const onError = (e: ErrorEvent) => reportClientError(e.message, e.error instanceof Error ? e.error.stack : undefined);
    const onRejection = (e: PromiseRejectionEvent) => {
      const r = e.reason;
      reportClientError(r instanceof Error ? r.message : String(r), r instanceof Error ? r.stack : undefined, "rejection");
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
