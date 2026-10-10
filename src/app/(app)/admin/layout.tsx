import { Suspense } from "react";
import { AdminTabs } from "@/components/admin/admin-tabs";

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <main className="mx-auto w-full max-w-6xl px-5 pb-24 pt-10 md:px-8 md:pt-14">
      <Suspense fallback={<div className="mb-8 h-12 max-w-3xl animate-pulse rounded-full bg-surface/60" />}>
        <AdminTabs />
      </Suspense>
      {children}
    </main>
  );
}
