"use client";

import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/client";

/** What NOVA says while it works, by how long it has been: calm, never the same dull word for 30 seconds. */
const PHASES: [number, string][] = [
  [0, "عم أفكّر…"],
  [4, "عم أرتّب أفكاري…"],
  [10, "السؤال بدو تركيز شوي…"],
  [22, "لسا معك، شوي كمان…"],
  [45, "طوّلت عليك، بس عم أتأكد من الجواب…"],
];
const phaseAt = (s: number) => PHASES.reduce((cur, [from, text]) => (s >= from ? text : cur), PHASES[0][1]);

/**
 * The «thinking» state: a living orb with a thin ring orbiting it, a line of shimmering text that changes as time passes (or the
 * specific thing it is doing — «عم أقرأ الصور… 3/20»), and a quiet seconds counter once it takes a while.
 */
export function Thinking({ label, name }: { label?: string; name: string }) {
  const tx = useT();
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const t = setInterval(() => setSecs(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  const text = label ?? tx(phaseAt(secs));
  return (
    <div className="nova-fade nova-think mt-6" role="status" aria-label={`${name} ${text}`}>
      <span className="nova-think-orb" aria-hidden>
        <span className="nova-mark is-thinking size-2.5" />
      </span>
      <span key={label ?? text} className="nova-fade nova-shimmer text-[13.5px]">
        {text}
      </span>
      {secs >= 6 && <span className="text-[11.5px] font-light tabular-nums text-faint/70">{tx("{n}ث", { n: secs })}</span>}
    </div>
  );
}
