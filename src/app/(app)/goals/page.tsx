import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireUserContext } from "@/server/auth/context";
import { listGoals } from "@/server/services/goal.service";
import { Plus, Target } from "lucide-react";
import { PageHero } from "@/components/shell/page-kit";
import { EmptyGoals, GoalCard } from "@/components/goals/goal-card";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("الأهداف") };
}

export default async function GoalsPage() {
  const t = await getT();
  return (
    <main className="mx-auto w-full max-w-5xl px-6 pb-24 pt-12 md:px-12 md:pt-20">
      <PageHero
        icon={<Target strokeWidth={1.5} />}
        eyebrow={t("الأهداف")}
        title={t("الأشياء الكبيرة.")}
        subtitle={t("مقسومة لخطوات صغيرة، ماشية معك يوم بيوم.")}
        action={
          <Link href={`/chat?q=${encodeURIComponent(t("بدي أحط هدف جديد"))}`} className="inline-flex items-center gap-2 rounded-full border border-line-strong px-5 py-2.5 text-sm transition-[border-color,color,box-shadow] duration-300 hover:border-accent hover:text-accent hover:shadow-[0_0_24px_rgb(165_151_255/0.18)]">
            <Plus className="size-4" strokeWidth={1.6} aria-hidden />
            {t("هدف جديد")}
          </Link>
        }
      />
      <Suspense fallback={<div className="grid gap-6 md:grid-cols-2">{[0, 1].map((i) => <div key={i} className="h-72 animate-pulse rounded-3xl bg-surface/60" />)}</div>}>
        <Goals />
      </Suspense>
    </main>
  );
}

async function Goals() {
  const t = await getT();
  const ctx = await requireUserContext();
  const goals = await listGoals(ctx, { includeDone: true });
  if (!goals.length) return <EmptyGoals />;
  const active = goals.filter((g) => g.status !== "COMPLETED" && g.status !== "ABANDONED");
  const done = goals.filter((g) => g.status === "COMPLETED");
  return (
    <div className="flex flex-col gap-16">
      <div className="grid items-start gap-6 md:grid-cols-2">
        {active.map((g, i) => (
          <GoalCard key={g.id} goal={g} index={i} />
        ))}
      </div>
      {done.length > 0 && (
        <section>
          <h2 className="eyebrow mb-6">{t("تحققت ✓")}</h2>
          <div className="grid items-start gap-6 md:grid-cols-2">
            {done.map((g, i) => (
              <GoalCard key={g.id} goal={g} index={i} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
