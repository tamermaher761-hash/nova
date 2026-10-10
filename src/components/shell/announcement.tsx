"use client";

import { useState } from "react";
import { Megaphone, Wrench, X } from "lucide-react";
import { useSiteNotice } from "./site-notice";
import { useT } from "@/lib/i18n/client";

const KEY = "nova:announcement-dismissed";
const read = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

/** A thin line at the top of the app: the owner's announcement (closable until its text changes), or, for an admin who can still use the app, a reminder that maintenance is on. */
export function Announcement() {
  const t = useT();
  const site = useSiteNotice();
  const [closed, setClosed] = useState<string | null>(null);
  if (!site) return null;
  const m = site.maintenance;
  const note = m?.bypass ? { text: t("وضع الصيانة شغّال للناس. إنت كأدمن بتقدر تكمّل عادي."), tone: "pause" as const } : !m && site.text && read() !== site.text && closed !== site.text ? { text: site.text, tone: "info" as const } : null;
  if (!note) return null;
  const Icon = note.tone === "pause" ? Wrench : Megaphone;
  return (
    <div role="status" className="nova-fade flex items-center justify-center gap-3 border-b border-accent/20 bg-accent/[0.07] px-5 py-2 text-center text-[13px] font-light text-foreground/90">
      <Icon className="size-[14px] shrink-0 text-accent" aria-hidden />
      <span className="min-w-0">{note.text}</span>
      {note.tone === "info" && (
        <button
          type="button"
          aria-label={t("أغلق")}
          onClick={() => {
            try {
              localStorage.setItem(KEY, note.text);
            } catch {
              /* private mode: it just comes back next time */
            }
            setClosed(note.text);
          }}
          className="grid size-6 shrink-0 place-items-center rounded-full text-muted transition-colors hover:text-foreground"
        >
          <X className="size-[14px]" aria-hidden />
        </button>
      )}
    </div>
  );
}
