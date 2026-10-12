"use client";

import { usePathname } from "next/navigation";
import { SegTabs } from "@/components/shell/seg-tabs";

const ITEMS = [
  { href: "/admin", label: "نظرة عامة" },
  { href: "/admin/users", label: "المستخدمين" },
  { href: "/admin/requests", label: "الطلبات" },
  { href: "/admin/settings", label: "الإعدادات" },
  { href: "/admin/support", label: "الدعم" },
  { href: "/admin/errors", label: "الأخطاء" },
  { href: "/admin/security", label: "الحماية" },
  { href: "/admin/system", label: "النظام" },
];

/** The eight rooms of the control panel; a violet pill slides to the one you're in. */
export function AdminTabs() {
  const pathname = usePathname();
  const current = ITEMS.reduce((best, it, i) => (it.href !== "/admin" && (pathname === it.href || pathname.startsWith(`${it.href}/`)) ? i : best), 0);
  return <SegTabs items={ITEMS} current={current} label="أقسام الإدارة" className="mb-8 max-w-4xl" />;
}
