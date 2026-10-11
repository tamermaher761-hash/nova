/**
 * Pages the owner can put under maintenance one by one (from the admin settings), while the rest of the app keeps working.
 * Plain data: used by the settings form, the API and the screen that replaces a page.
 */
export const MAINTENANCE_PAGES = [
  { key: "chat", href: "/chat", label: "المحادثة" },
  { key: "dashboard", href: "/dashboard", label: "اليوم" },
  { key: "tasks", href: "/tasks", label: "المهام" },
  { key: "calendar", href: "/calendar", label: "التقويم" },
  { key: "goals", href: "/goals", label: "الأهداف" },
  { key: "expenses", href: "/expenses", label: "المصاريف" },
  { key: "memory", href: "/memory", label: "الذاكرة" },
  { key: "usage", href: "/usage", label: "الاستهلاك" },
  { key: "support", href: "/support", label: "الدعم" },
  { key: "settings", href: "/settings", label: "الإعدادات" },
  { key: "pricing", href: "/pricing", label: "الأسعار" },
] as const;

export type MaintenancePageKey = (typeof MAINTENANCE_PAGES)[number]["key"];
export const MAINTENANCE_PAGE_KEYS = MAINTENANCE_PAGES.map((p) => p.key) as string[];

/** Which of the listed pages `pathname` belongs to (the page itself or anything under it), or null. The admin area is never listed. */
export function pageKeyOf(pathname: string): MaintenancePageKey | null {
  return MAINTENANCE_PAGES.find((p) => pathname === p.href || pathname.startsWith(`${p.href}/`))?.key ?? null;
}
