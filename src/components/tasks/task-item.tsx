"use client";

import { Check } from "lucide-react";
import { formatDue, formatMinutes } from "@/lib/format/due";
import type { TaskDTO } from "@/server/services/task.service";
import { PRIORITY_DOT, PRIORITY_LABEL } from "./task-fields";
import { useLocale, useT } from "@/lib/i18n/client";

export function TaskItem({
  task,
  todayLocal,
  onToggle,
  onOpen,
  index = 0,
}: {
  task: TaskDTO;
  todayLocal: string;
  onToggle: (task: TaskDTO) => void;
  onOpen: (task: TaskDTO) => void;
  index?: number;
}) {
  const t = useT();
  const locale = useLocale();
  const done = task.status === "COMPLETED";
  const overdue = task.effectiveStatus === "OVERDUE";

  return (
    <li style={{ ["--i" as string]: index }} className="nova-item group -mx-3 flex items-start gap-4 rounded-xl border-b border-line px-3 py-4 transition-colors duration-300 hover:bg-foreground/[0.025]">
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={done ? t("إلغاء إنجاز: {title}", { title: task.title }) : t("إنجاز: {title}", { title: task.title })}
        onClick={() => onToggle(task)}
        className={`mt-1 grid size-[18px] shrink-0 place-items-center rounded-full border transition-all duration-300 ${
          done ? "border-accent bg-accent text-accent-ink" : "border-line-strong hover:border-accent"
        }`}
      >
        {done && <Check className="nova-check-pop size-3" strokeWidth={2.4} aria-hidden />}
      </button>

      <button type="button" onClick={() => onOpen(task)} className="min-w-0 flex-1 text-start">
        <span className={`block break-words text-[15px] transition-colors duration-300 ${done ? "text-faint line-through decoration-faint" : ""}`}>{task.title}</span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint">
          {task.priority !== "MEDIUM" && (
            <span className="flex items-center gap-1">
              <span className={`size-2 rounded-full ${PRIORITY_DOT[task.priority]}`} aria-hidden />
              {t(PRIORITY_LABEL[task.priority])}
            </span>
          )}
          {task.dueLocal && (
            <span className={overdue ? "font-medium text-danger" : ""}>
              {overdue && t("متأخرة ·")}
              {formatDue(task.dueLocal, todayLocal, locale, t)}
            </span>
          )}
          {task.estimatedMinutes && (
            <span className="flex items-center gap-1">
              
              {formatMinutes(task.estimatedMinutes, t)}
            </span>
          )}
          {task.category && <span>{task.category}</span>}
        </span>
      </button>
    </li>
  );
}
