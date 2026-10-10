"use client";

import type { ReactNode } from "react";

/** A soft panel that brightens its border when you hover or focus inside it. */
export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`nova-panel ${className}`}>{children}</div>;
}

/** A small titled block inside a section: «أوقات الهدوء» + one line of explanation + its controls. */
export function Block({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="nova-row px-5 py-5 md:px-6">
      <h3 className="text-[15px] font-normal">{title}</h3>
      {hint && <p className="mt-1 text-[13px] font-light leading-relaxed text-faint">{hint}</p>}
      <div className="mt-4">{children}</div>
    </div>
  );
}

/** The switch: the thumb springs across and the track glows when it is on. */
export function SwitchControl({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`nova-switch relative h-7 w-12 shrink-0 rounded-full ring-1 ring-inset disabled:opacity-50 ${on ? "bg-accent ring-accent shadow-[0_0_16px_rgb(165_151_255/0.35)]" : "bg-raised ring-line-strong"}`}
    >
      <span className={`nova-switch-thumb absolute top-1 size-5 rounded-full ${on ? "start-[1.5rem] bg-accent-ink" : "start-1 bg-muted"}`} />
    </button>
  );
}

/** A row with a label, a hint and a switch at the end. */
export function SwitchRow({ on, onChange, label, hint, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; hint: string; disabled?: boolean }) {
  return (
    <div className="nova-row flex items-start justify-between gap-6 px-5 py-5 md:px-6">
      <div className="min-w-0">
        <p className="text-[15px]">{label}</p>
        <p className="mt-1 text-[13px] font-light leading-relaxed text-faint">{hint}</p>
      </div>
      <SwitchControl on={on} onChange={onChange} label={label} disabled={disabled} />
    </div>
  );
}

export const inputClass =
  "h-12 rounded-xl border border-line bg-background/40 px-4 text-[15px] font-light outline-none transition-[border-color,box-shadow] duration-300 placeholder:text-faint focus:border-accent/40 focus:shadow-[0_0_0_4px_rgb(165_151_255/0.07)]";
export const primaryButton =
  "rounded-full bg-accent px-6 py-2.5 text-sm text-accent-ink transition-[opacity,transform,box-shadow] duration-300 hover:opacity-90 hover:shadow-[0_0_24px_rgb(165_151_255/0.3)] disabled:opacity-60";
export const ghostButton = "rounded-full border border-line-strong px-5 py-2 text-sm transition-colors duration-300 hover:border-accent hover:text-accent disabled:opacity-50";
