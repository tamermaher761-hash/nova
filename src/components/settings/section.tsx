"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** One chapter of the settings page. It rises into view the first time it is scrolled to. */
export function SettingsSection({ id, n, icon, title, hint, children }: { id: string; n: number; icon: ReactNode; title: string; hint: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setShown(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.05 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <section ref={ref} id={id} data-settings-section className={`nova-reveal scroll-mt-24 ${shown ? "is-in" : ""}`}>
      <header className="mb-5 flex items-start gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-line bg-surface/60 text-accent [&>svg]:size-[19px]">{icon}</span>
        <div className="min-w-0">
          <p className="text-[11px] font-medium tabular-nums tracking-[0.2em] text-faint">{String(n).padStart(2, "0")}</p>
          <h2 className="mt-0.5 text-[22px] font-light tracking-tight">{title}</h2>
          <p className="mt-1 text-[14px] font-light text-muted">{hint}</p>
        </div>
      </header>
      {children}
    </section>
  );
}
