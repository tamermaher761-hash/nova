"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n/client";

export type NavSection = { id: string; label: string; icon: ReactNode };

/** The index of the page: follows what you are reading (a violet marker slides between the entries) and jumps on click. */
export function SettingsNav({ sections }: { sections: NavSection[] }) {
  const t = useT();
  const [active, setActive] = useState(0);
  useEffect(() => {
    const els = sections.map((s) => document.getElementById(s.id)).filter((x): x is HTMLElement => Boolean(x));
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (hit) setActive(sections.findIndex((s) => s.id === hit.target.id));
      },
      { rootMargin: "-20% 0px -65% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [sections]);

  return (
    <nav aria-label={t("أقسام الإعدادات")} className="nova-snav">
      <ul className="nova-snav-list">
        <span aria-hidden className="nova-snav-mark" style={{ ["--i" as string]: active }} />
        {sections.map(({ id, label, icon }, i) => (
          <li key={id}>
            <a href={`#${id}`} aria-current={i === active ? "true" : undefined} className="nova-snav-item">
              <span aria-hidden className="grid shrink-0 place-items-center [&>svg]:size-[15px]">{icon}</span>
              <span>{label}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
