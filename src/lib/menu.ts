"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A dropdown that opens AND closes with an animation: «closed» → «open» → «closing» (the exit animation plays) → «closed».
 * Closing on a click outside / Escape is built in. `ref` (returned separately) goes on the wrapper that contains both the button and the panel.
 */
export function useMenu(exitMs = 170) {
  const [state, setState] = useState<"closed" | "open" | "closing">("closed");
  const ref = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    setState((s) => (s === "open" ? "closing" : s));
    setTimeout(() => setState((s) => (s === "closing" ? "closed" : s)), exitMs + 40); // also covers «reduce motion» (no animationend)
  }, [exitMs]);
  const open = useCallback(() => setState("open"), []);
  const toggle = useCallback(() => (state === "open" ? close() : open()), [state, close, open]);

  useEffect(() => {
    if (state !== "open") return;
    const outside = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && close();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("click", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("click", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [state, close]);

  return { ref, menu: { mounted: state !== "closed", closing: state === "closing", isOpen: state === "open", open, close, toggle } };
}
