"use client";

import { X } from "lucide-react";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { updateTaskAction, type TaskFormState } from "@/server/actions/tasks";
import type { TaskDTO } from "@/server/services/task.service";
import { TaskDetailFields } from "./task-fields";
import { useT } from "@/lib/i18n/client";

/** Bottom sheet on phones, centered dialog on desktop (native <dialog>: focus trap + Esc for free). */
export function TaskEditDialog({
  task,
  onClose,
  onDelete,
}: {
  task: TaskDTO;
  onClose: () => void;
  onDelete: (task: TaskDTO) => void;
}) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState<TaskFormState, FormData>(async (prev, data) => {
    const result = await updateTaskAction(task.id, prev, data);
    if (result.status === "success") onClose();
    return result;
  }, { status: "idle" });
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  };

  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      className="m-0 mt-auto w-full max-w-none rounded-t-3xl bg-background p-0 text-foreground backdrop:bg-black/40 md:m-auto md:max-w-lg md:rounded-2xl"
    >
      <form onSubmit={onSubmit} className="flex max-h-[85dvh] flex-col">
        <div className="flex items-center justify-between border-b border-line p-4">
          <h2 className="font-semibold">{t("تعديل المهمة")}</h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label={t("إغلاق")} className="grid size-10 place-items-center rounded-xl hover:bg-raised">
            <X className="size-5" aria-hidden />
          </button>
        </div>

        <div className="flex flex-col gap-3 overflow-y-auto p-4">
          <label className="flex flex-col gap-1 text-sm">
            {t("العنوان")}
            <input name="title" required maxLength={200} defaultValue={task.title} className="h-11 rounded-xl border border-line-strong bg-transparent px-3 text-base" />
            {errors.title && <span className="text-xs text-danger">{t(errors.title)}</span>}
          </label>
          <TaskDetailFields task={task} errors={errors} />
          {state.status === "error" && !Object.keys(errors).length && (
            <p role="alert" className="text-sm text-danger">{t(state.message)}</p>
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-line p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <button type="submit" disabled={pending} className="h-11 flex-1 rounded-xl bg-foreground font-medium text-background disabled:opacity-60">
            {pending ? t("عم نحفظ…") : t("حفظ")}
          </button>
          <button
            type="button"
            onClick={() => (confirmDelete ? onDelete(task) : setConfirmDelete(true))}
            className={`h-11 rounded-xl px-4 text-sm transition ${confirmDelete ? "bg-danger text-white" : "text-danger hover:bg-danger/10"}`}
          >
            {confirmDelete ? t("متأكد؟ احذف") : t("حذف")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
