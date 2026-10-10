"use client";

import { useEffect, useRef } from "react";

/** Scrollable box that opens at a given offset (e.g. the current hour). */
export function AutoScroll({ top, className, children }: { top: number; className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = Math.max(0, top);
  }, [top]);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
