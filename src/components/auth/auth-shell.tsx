import Link from "next/link";
import type { ReactNode } from "react";
import { CalendarDays, Brain, Sparkles } from "lucide-react";
import { SiteHeader } from "@/components/site/site-header";
import { OplexCredit } from "@/components/brand/oplex";
import { getT } from "@/lib/i18n/server";

const POINTS = [
  { icon: Sparkles, title: "بيحكي مثلك", text: "بلهجتك، بدون تكلّف، وبيتعلّم أسلوبك." },
  { icon: CalendarDays, title: "بيرتّب يومك", text: "مواعيد ومهام وتذكيرات من جملة وحدة." },
  { icon: Brain, title: "بيتذكّر", text: "اللي بتحبه وبتحتاجه، وإنت اللي بتتحكم فيه." },
];

/**
 * Sign in / sign up: the form on one side, and on the other a small living scene — the orb, a snippet of a real conversation that
 * writes an appointment for you, and three reasons. On a phone only the form is shown.
 */
export async function AuthShell({ mode, title, subtitle, children }: { mode: "sign-in" | "sign-up"; title: string; subtitle: string; children: ReactNode }) {
  const tx = await getT();
  return (
    <div className="nova-ambient flex min-h-dvh flex-col">
      <SiteHeader highlight={mode} />
      <main className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-10 px-5 py-10 md:px-8 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-20 lg:py-16">
        <div className="nova-rise mx-auto w-full max-w-md lg:mx-0">
          <h1 className="text-4xl font-extralight tracking-tight md:text-5xl">{title}</h1>
          <p className="mt-3 text-[15px] font-light leading-relaxed text-muted">{subtitle}</p>
          <div className="nova-panel mt-9 p-6 shadow-[0_30px_90px_rgb(0_0_0/0.45)] backdrop-blur-xl md:p-8">{children}</div>
          <p className="mt-6 text-center text-[13px] font-light text-faint">
            {tx("بدك تجرّب أول؟")}{" "}
            <Link href="/" className="inline-block py-2 text-muted underline decoration-faint underline-offset-4 transition-colors hover:text-foreground">
              {tx("احكي مع Oplex كضيف")}
            </Link>
          </p>
          <p className="mt-7 text-center">
            <OplexCredit />
          </p>
        </div>

        <aside aria-hidden className="relative hidden lg:block">
          <div className="nova-glow relative mx-auto max-w-lg">
            <div className="nova-stagger flex flex-col gap-6">
              <div className="flex items-center gap-5">
                <span className="nova-hero scale-[0.8]">
                  <span className="nova-mark size-9" />
                </span>
                <p className="text-[13px] font-medium tracking-[0.38em] text-accent/80">Oplex</p>
              </div>

              <div className="nova-panel p-5">
                <p className="text-[11.5px] font-medium text-faint">{tx("أنت")}</p>
                <p className="mt-1.5 text-[15px] font-light leading-7">{tx("يوم الأحد عندي موعد دكتور الساعة 2، وذكّرني قبلو بساعة.")}</p>
                <div className="nova-thread mt-5">
                  <p className="flex items-center gap-2.5 text-[11.5px] font-medium tracking-[0.3em] text-accent/80">
                    <span className="nova-mark size-[9px]" />
                    Oplex
                  </p>
                  <p className="mt-1.5 text-[15px] font-light leading-7 text-muted">{tx("تمام ✓ ضفتلك موعد الدكتور الأحد 2:00 م، وبذكّرك الساعة 1.")}</p>
                  <div className="mt-3 flex items-center gap-3 rounded-xl border border-accent/25 bg-accent/[0.04] px-4 py-3">
                    <CalendarDays className="size-[17px] text-accent" strokeWidth={1.5} />
                    <span className="text-[13.5px] font-light">{tx("موعد دكتور · الأحد · 2:00 م")}</span>
                  </div>
                </div>
              </div>

              <ul className="grid gap-3">
                {POINTS.map(({ icon: Icon, title, text }) => (
                  <li key={title} className="flex items-start gap-4">
                    <span className="nova-badge shrink-0">
                      <Icon strokeWidth={1.5} />
                    </span>
                    <span>
                      <span className="block text-[15px]">{tx(title)}</span>
                      <span className="mt-0.5 block text-[13.5px] font-light text-muted">{tx(text)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
