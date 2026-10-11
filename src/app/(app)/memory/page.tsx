import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUserContext } from "@/server/auth/context";
import { listMemories } from "@/server/services/memory.service";
import { Brain } from "lucide-react";
import { PageHero } from "@/components/shell/page-kit";
import { MemoryList } from "@/components/memory/memory-list";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("الذاكرة") };
}

export default function MemoryPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-6 pb-24 pt-12 md:px-12 md:pt-20">
      <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-surface" />}>
        <Content />
      </Suspense>
    </main>
  );
}

async function Content() {
  const t = await getT();
  const ctx = await requireUserContext();
  const items = await listMemories(ctx);
  return (
    <>
      <PageHero icon={<Brain strokeWidth={1.5} />} eyebrow={t("الذاكرة")} title={t("شو بيعرف Oplex عنك")} subtitle={t("بس الأشياء اللي وافقت عليها. فيك تعدّل أو تحذف أي شي بأي وقت.")} chips={[{ text: t("{length} شي محفوظ", { length: items.length }), tone: "accent" }]} />
      <MemoryList items={items} />
    </>
  );
}
