import type { ReactNode } from "react";

/**
 * The top of every page: a soft violet glow, an icon badge, a big light title, a line of explanation, a few facts as chips and an
 * optional action. Everything arrives one piece after another (nova-stagger).
 */
export function PageHero({ icon, eyebrow, title, subtitle, chips, action }: { icon: ReactNode; eyebrow: string; title: string; subtitle?: string; chips?: { text: string; tone?: "accent" | "danger" | "plain" }[]; action?: ReactNode }) {
  return (
    <header className="nova-glow relative mb-8 md:mb-10">
      <div className="nova-stagger flex items-start justify-between gap-6">
        <div className="min-w-0">
          <div className="mb-5 flex items-center gap-3">
            <span className="nova-badge" aria-hidden>
              {icon}
            </span>
            <p className="eyebrow">{eyebrow}</p>
          </div>
          <h1 className="text-4xl font-light tracking-tight md:text-5xl">{title}</h1>
          {subtitle && <p className="mt-3 max-w-xl text-[15px] font-light leading-relaxed text-muted">{subtitle}</p>}
          {chips && chips.length > 0 && (
            <ul className="mt-5 flex flex-wrap gap-2">
              {chips.map((c) => (
                <li
                  key={c.text}
                  className={`rounded-full border px-3.5 py-1.5 text-[12.5px] font-light ${c.tone === "accent" ? "border-accent/30 text-foreground" : c.tone === "danger" ? "border-danger/40 text-danger" : "border-line text-muted"}`}
                >
                  {c.text}
                </li>
              ))}
            </ul>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </header>
  );
}

/** A calm empty state: a floating icon, a sentence, and what to do about it. */
export function EmptyState({ icon, title, hint, children }: { icon: ReactNode; title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="nova-rise nova-panel flex flex-col items-center px-6 py-14 text-center">
      <span className="nova-float nova-badge nova-badge-lg" aria-hidden>
        {icon}
      </span>
      <p className="mt-6 text-xl font-light">{title}</p>
      {hint && <p className="mt-2 max-w-sm text-[14.5px] font-light leading-relaxed text-muted">{hint}</p>}
      {children && <div className="mt-7">{children}</div>}
    </div>
  );
}
