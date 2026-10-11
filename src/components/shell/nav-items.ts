import { Brain, CalendarDays, Gauge, LifeBuoy, Target, ListChecks, MessageCircle, Settings, Wallet, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; soon?: boolean; desktopOnly?: boolean };

// `soon` items are visible (so the shape of the app is clear) but disabled until their step ships.
export const NAV_ITEMS: NavItem[] = [
  { href: "/chat", label: "Oplex", icon: MessageCircle },
  { href: "/tasks", label: "المهام", icon: ListChecks },
  { href: "/calendar", label: "التقويم", icon: CalendarDays },
  { href: "/goals", label: "الأهداف", icon: Target },
  { href: "/expenses", label: "المصاريف", icon: Wallet },
  { href: "/memory", label: "الذاكرة", icon: Brain, desktopOnly: true },
  { href: "/usage", label: "الاستهلاك", icon: Gauge, desktopOnly: true },
  { href: "/support", label: "الدعم", icon: LifeBuoy, desktopOnly: true },
  { href: "/settings", label: "الإعدادات", icon: Settings },
];
