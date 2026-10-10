import type { Metadata } from "next";
import { Suspense } from "react";
import { SlidersHorizontal } from "lucide-react";
import { requireAdminPage } from "@/server/admin/guard";
import { SETTING_DEFAULTS, getSettings } from "@/server/admin/settings";
import { PageHero } from "@/components/shell/page-kit";
import { SettingsForm } from "@/components/admin/settings-form";

export const metadata: Metadata = { title: "الإعدادات · الإدارة" };

export default function AdminSettingsPage() {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-3xl bg-surface/60" />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  await requireAdminPage();
  const values = await getSettings();
  return (
    <>
      <PageHero icon={<SlidersHorizontal strokeWidth={1.5} />} eyebrow="الإعدادات" title="تحكّم بالنظام" subtitle="غيّر الحدود وأطلق إعلان أو وقّف الشات للصيانة، بدون إعادة تشغيل. الأسعار نفسها من ملف .env." chips={values.maintenance ? [{ text: "وضع الصيانة شغّال", tone: "danger" }] : undefined} />
      <div className="nova-panel p-6 md:p-8">
        <SettingsForm values={values} defaults={SETTING_DEFAULTS} />
      </div>
    </>
  );
}
