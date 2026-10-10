"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { nextCount, safeCut } from "@/lib/typewriter";
import { Markdown } from "./markdown";

const subscribeReduce = (cb: () => void) => {
  const q = window.matchMedia("(prefers-reduced-motion: reduce)");
  q.addEventListener("change", cb);
  return () => q.removeEventListener("change", cb);
};

/**
 * An answer that "types itself": text arrives in bursts, but is shown at an even pace, word by word (formulas appear whole),
 * with a soft caret while it writes. Finished messages (history) render instantly. Reduced-motion → no animation at all.
 */
export function TypedMarkdown({ text, live }: { text: string; live: boolean }) {
  const reduce = useSyncExternalStore(subscribeReduce, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => false);
  const [shown, setShown] = useState(live ? 0 : text.length);
  const total = useRef(text.length);
  useEffect(() => {
    total.current = text.length;
  }, [text]);
  const animating = !reduce && (live || shown < text.length);
  useEffect(() => {
    if (!animating) return;
    const t = setInterval(() => setShown((n) => nextCount(n, total.current)), 40);
    return () => clearInterval(t);
  }, [animating]);
  return (
    <div className={animating ? "nova-typing" : undefined}>
      <Markdown text={reduce ? text : safeCut(text, Math.min(shown, text.length))} />
    </div>
  );
}
