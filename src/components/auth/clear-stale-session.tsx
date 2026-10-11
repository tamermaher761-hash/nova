"use client";

import { useEffect } from "react";

/** The session cookie in this browser points at nothing (it expired, or the database was replaced): remove it, so «/» and «/chat» show the guest chat again. */
export function ClearStaleSession() {
  useEffect(() => {
    void fetch("/api/auth/sign-out", { method: "POST" })
      .catch(() => undefined)
      .finally(() => window.history.replaceState(null, "", "/sign-in"));
  }, []);
  return null;
}
