"use client";

import type { TaskDTO } from "@/server/services/task.service";
import { useT } from "@/lib/i18n/client";

export const PRIORITY_LABEL = { URGENT: "عاجلة", HIGH: "عالية", MEDIUM: "متوسطة", LOW: "منخفضة" } as const;
export const PRIORITY_DOT = {
  URGENT: "bg-danger",
  HIGH: "bg-accent",
  MEDIUM: "bg-muted",
  LOW: "bg-faint",
} as const;

const input =
  "h-11 w-full rounded-xl border border-line-strong bg-transparent px-3 text-base outline-none focus:border-foreground/50";

/** Shared detail fields (quick-add "more" panel + edit dialog). */
export function TaskDetailFields({
  task,
  errors = {},
}: {
  task?: Pick<TaskDTO, "description" | "priority" | "dueLocal" | "estimatedMinutes" | "category">;
  errors?: Record<string, string>;
}) {
  const t = useT();
  return (
    <div className="grid grid-cols-2 gap-3">
      <label className="col-span-2 flex flex-col gap-1 text-sm">
        {t("تفاصيل")}
        <textarea name="description" rows={2} defaultValue={task?.description ?? ""} className={`${input} h-auto py-2`} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t("التاريخ")}
        <input type="date" name="dueDate" defaultValue={task?.dueLocal?.date ?? ""} dir="ltr" className={input} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t("الوقت (اختياري)")}
        <input type="time" name="dueTime" defaultValue={task?.dueLocal?.time ?? ""} dir="ltr" className={input} />
      </label>
      {errors.due && <p className="col-span-2 text-xs text-danger">{t(errors.due)}</p>}
      <label className="flex flex-col gap-1 text-sm">
        {t("الأولوية")}
        <select name="priority" defaultValue={task?.priority ?? "MEDIUM"} className={`${input} bg-background`}>
          {(Object.keys(PRIORITY_LABEL) as (keyof typeof PRIORITY_LABEL)[]).map((p) => (
            <option key={p} value={p}>
              {t(PRIORITY_LABEL[p])}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t("المدة المتوقعة (دقائق)")}
        <input
          type="number"
          name="estimatedMinutes"
          min={1}
          max={1440}
          inputMode="numeric"
          defaultValue={task?.estimatedMinutes ?? ""}
          className={input}
        />
      </label>
      <label className="col-span-2 flex flex-col gap-1 text-sm">
        {t("التصنيف")}
        <input name="category" maxLength={40} placeholder={t("جامعة، شغل، بيت…")} defaultValue={task?.category ?? ""} className={input} />
      </label>
    </div>
  );
}
