"use client";

import Link from "next/link";

/**
 * A segmented switch between views of one page (links, so each view has an address). Equal-width segments; a violet pill slides
 * to the current one. `current` is the index of the active item.
 */
export function SegTabs({ items, current, label, className = "" }: { items: { href: string; label: string }[]; current: number; label: string; className?: string }) {
  return (
    <nav aria-label={label} className={`nova-seg ${className}`} style={{ ["--n" as string]: items.length, ["--i" as string]: Math.max(0, current) }}>
      <span aria-hidden className="nova-seg-pill" />
      {items.map((it, i) => (
        <Link key={it.href} href={it.href} scroll={false} aria-current={i === current ? "page" : undefined} className="nova-seg-item">
          {it.label}
        </Link>
      ))}
    </nav>
  );
}
