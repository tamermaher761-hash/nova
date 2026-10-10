"use client";

import { usePathname } from "next/navigation";
import { Suspense, useEffect } from "react";

const PANE = ".nova-pane";

/** The pane is lifted out of its «leaving» state as soon as the address changes (the new page is there) — see PathWatcher. */
function PathWatcher() {
  const pathname = usePathname();
  useEffect(() => {
    document.querySelector(PANE)?.classList.remove("is-leaving");
  }, [pathname]);
  return null;
}

/**
 * Leaving a page: the moment an in-app link to ANOTHER page is clicked, the current page fades and lifts away (CSS: `.nova-pane.is-leaving`);
 * the next page then comes in with its own fade (the template). If the navigation doesn't happen after all, the page comes back.
 * Links that only change the query (tabs, calendar days) or the hash don't fade the page out — the page stays.
 */
export function PageLeave() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname || url.pathname.startsWith("/api/")) return;
      const pane = document.querySelector(PANE);
      if (!pane) return;
      pane.classList.add("is-leaving");
      clearTimeout(timer);
      timer = setTimeout(() => pane.classList.remove("is-leaving"), 1500); // the safety net
    };
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      clearTimeout(timer);
    };
  }, []);
  return (
    <Suspense fallback={null}>
      <PathWatcher />
    </Suspense>
  );
}

/** Rendered inside the template: when a new page mounts, the old one is gone — lift the «leaving» state. */
export function PageEntered() {
  useEffect(() => {
    document.querySelector(PANE)?.classList.remove("is-leaving");
  }, []);
  return null;
}
