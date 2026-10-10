import type { Metadata } from "next";
import { ListChecks } from "lucide-react";
import { Suspense } from "react";
import { requireUserContext } from "@/server/auth/context";
import { listTasks } from "@/server/services/task.service";
import { nowIn } from "@/lib/time";
import { TASK_VIEWS, type TaskView } from "@/lib/validation/task";
import { PageHero } from "@/components/shell/page-kit";
import { SegTabs } from "@/components/shell/seg-tabs";
import { QuickAdd } from "@/components/tasks/quick-add";
import { TaskList } from "@/components/tasks/task-list";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("المهام") };
}

const TABS: { view: TaskView; label: string; empty: string }[] = [
  { view: "today", label: "اليوم", empty: "ما في شي لليوم 🎉" },
  { view: "upcoming", label: "القادمة", empty: "ما في مهام قادمة." },
  { view: "all", label: "الكل", empty: "ما في مهام مفتوحة. ضيف أول مهمة فوق." },
  { view: "completed", label: "المنجزة", empty: "لسا ما أنجزت شي." },
];

export default function TasksPage({ searchParams }: PageProps<"/tasks">) {
  return (
    <main className="mx-auto w-full max-w-2xl px-6 pb-24 pt-12 md:px-12 md:pt-20">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-surface" />}>
        <TasksContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function TasksContent({ searchParams }: Pick<PageProps<"/tasks">, "searchParams">) {
  const tx = await getT();
  const raw = (await searchParams).view;
  const view: TaskView = TASK_VIEWS.includes(raw as TaskView) ? (raw as TaskView) : "today";
  const ctx = await requireUserContext();
  const tasks = await listTasks(ctx, view);
  const todayLocal = nowIn(ctx.timezone).toISODate()!;
  const tab = TABS.find((t) => t.view === view)!;

  const sections =
    view === "today"
      ? [
          { title: tx("متأخرة"), tone: "danger" as const, tasks: tasks.filter((t) => t.effectiveStatus === "OVERDUE") },
          { title: tx("اليوم"), tasks: tasks.filter((t) => t.effectiveStatus !== "OVERDUE") },
        ]
      : [{ tasks }];

  const overdue = tasks.filter((t) => t.effectiveStatus === "OVERDUE").length;
  const chips = [{ text: `${tasks.length} ${view === "completed" ? tx("منجزة") : tx("مهمة")}` }, ...(overdue ? [{ text: tx("{overdue} متأخرة", { overdue }), tone: "danger" as const }] : [])];

  return (
    <div className="flex flex-col gap-8">
      <PageHero icon={<ListChecks strokeWidth={1.5} />} eyebrow={tx("المهام")} title={tx("شو لازم ينعمل.")} subtitle={tx("اكتب المهمة وخلّص. الباقي عليّ.")} chips={chips} />
      <QuickAdd defaultDate={view === "today" ? todayLocal : undefined} />

      <SegTabs label={tx("عرض المهام")} className="max-w-md" current={TABS.findIndex((t) => t.view === view)} items={TABS.map((t) => ({ href: `/tasks?view=${t.view}`, label: tx(t.label) }))} />

      <TaskList key={view} sections={sections} todayLocal={todayLocal} empty={tx(tab.empty)} />
    </div>
  );
}
