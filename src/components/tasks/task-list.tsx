"use client";

import { useCallback, useEffect, useOptimistic, useState, useTransition } from "react";
import { ListChecks } from "lucide-react";
import { EmptyState } from "@/components/shell/page-kit";
import { deleteTaskAction, restoreTaskAction, toggleTaskAction } from "@/server/actions/tasks";
import type { TaskDTO } from "@/server/services/task.service";
import { TaskItem } from "./task-item";
import { TaskEditDialog } from "./task-edit-dialog";
import { useT } from "@/lib/i18n/client";

type Section = { title?: string; tone?: "danger"; tasks: TaskDTO[] };

export function TaskList({ sections, todayLocal, empty }: { sections: Section[]; todayLocal: string; empty: string }) {
  const tx = useT();
  const [, startTransition] = useTransition();
  const [editing, setEditing] = useState<TaskDTO | null>(null);
  const [undo, setUndo] = useState<TaskDTO | null>(null);

  // Optimistic UI: the checkbox / removal reacts instantly, the server catches up.
  const all = sections.flatMap((s) => s.tasks);
  const [optimistic, applyOptimistic] = useOptimistic(
    all,
    (state, change: { id: string; completed?: boolean; removed?: boolean }) =>
      change.removed
        ? state.filter((t) => t.id !== change.id)
        : state.map((t) =>
            t.id === change.id
              ? { ...t, status: change.completed ? "COMPLETED" : "TODO", effectiveStatus: change.completed ? "COMPLETED" : t.effectiveStatus === "COMPLETED" ? "TODO" : t.effectiveStatus }
              : t,
          ) as TaskDTO[],
  );
  const byId = new Map(optimistic.map((t) => [t.id, t]));

  const toggle = (task: TaskDTO) =>
    startTransition(async () => {
      const completed = task.status !== "COMPLETED";
      applyOptimistic({ id: task.id, completed });
      await toggleTaskAction(task.id, completed);
    });

  const remove = (task: TaskDTO) => {
    setEditing(null);
    startTransition(async () => {
      applyOptimistic({ id: task.id, removed: true });
      const { ok } = await deleteTaskAction(task.id);
      if (ok) setUndo(task);
    });
  };

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(t);
  }, [undo]);

  const restore = () => {
    if (!undo) return;
    const id = undo.id;
    setUndo(null);
    startTransition(async () => {
      await restoreTaskAction(id);
    });
  };

  const close = useCallback(() => setEditing(null), []);
  const visible = sections.map((s) => ({ ...s, tasks: s.tasks.map((t) => byId.get(t.id)).filter(Boolean) as TaskDTO[] }));
  const isEmpty = visible.every((s) => s.tasks.length === 0);

  return (
    <>
      {isEmpty ? (
        <EmptyState icon={<ListChecks strokeWidth={1.4} />} title={empty} hint={tx("اكتب مهمة فوق وبتظهر هون.")} />
      ) : (
        visible.map((s, i) =>
          s.tasks.length ? (
            <section key={i} className="mb-10">
              {s.title && (
                <h2 className={`eyebrow border-b border-line pb-3 ${s.tone === "danger" ? "!text-danger" : ""}`}>
                  {s.title} · {s.tasks.length}
                </h2>
              )}
              <ul>
                {s.tasks.map((t, ti) => (
                  <TaskItem key={t.id} task={t} index={ti} todayLocal={todayLocal} onToggle={toggle} onOpen={setEditing} />
                ))}
              </ul>
            </section>
          ) : null,
        )
      )}

      {editing && <TaskEditDialog task={editing} onClose={close} onDelete={remove} />}

      {undo && (
        <div role="status" className="fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-sm items-center justify-between gap-3 nova-rise rounded-full border border-line-strong bg-raised px-5 py-3 text-sm text-foreground md:bottom-6">
          <span className="truncate">{tx("انحذفت: {title}", { title: undo.title })}</span>
          <button type="button" onClick={restore} className="shrink-0 text-accent">
            {tx("تراجع")}
          </button>
        </div>
      )}
    </>
  );
}
