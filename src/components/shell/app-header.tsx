"use client";

import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { Brain, CalendarDays, Gauge, LayoutDashboard, ListChecks, Settings, ShieldCheck, Target, Wallet, type LucideIcon } from "lucide-react";
import { HeaderCluster } from "./header-cluster";
import { useT } from "@/lib/i18n/client";

const SECTIONS: { prefix: string; title: string; icon: LucideIcon }[] = [
  { prefix: "/tasks", title: "المهام", icon: ListChecks },
  { prefix: "/calendar", title: "التقويم", icon: CalendarDays },
  { prefix: "/goals", title: "الأهداف", icon: Target },
  { prefix: "/expenses", title: "المصاريف", icon: Wallet },
  { prefix: "/memory", title: "الذاكرة", icon: Brain },
  { prefix: "/usage", title: "الاستهلاك", icon: Gauge },
  { prefix: "/settings", title: "الإعدادات", icon: Settings },
  { prefix: "/dashboard", title: "اليوم", icon: LayoutDashboard },
  { prefix: "/admin", title: "الإدارة", icon: ShieldCheck },
];

function Bar({ title, Icon }: { title?: string; Icon?: LucideIcon }) {
  return (
    <header data-keep className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-line/50 bg-background/70 px-5 backdrop-blur-xl md:px-8">
      <div className="flex min-w-0 items-center gap-3">
        {Icon && (
          <span className="nova-fade grid size-8 place-items-center rounded-xl border border-line text-accent" aria-hidden>
            <Icon className="size-[15px]" strokeWidth={1.5} />
          </span>
        )}
        <p key={title} className="nova-fade truncate text-[14px] font-light text-muted">
          {title}
        </p>
      </div>
      <HeaderCluster />
    </header>
  );
}

function PathBar() {
  const t = useT();
  const pathname = usePathname();
  if (pathname.startsWith("/chat")) return null; // a chat has its own header (title, menu, the same cluster)
  const s = SECTIONS.find((x) => pathname === x.prefix || pathname.startsWith(`${x.prefix}/`));
  return <Bar title={s ? t(s.title) : undefined} Icon={s?.icon} />;
}

/** The header of every page except the chat: where you are on one side, notifications and your profile on the other. */
export function AppHeader() {
  return (
    <Suspense fallback={<Bar />}>
      <PathBar />
    </Suspense>
  );
}
