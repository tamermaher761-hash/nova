"use client";

import { Plus, SlidersHorizontal } from "lucide-react";
import { startTransition, useActionState, useRef, useState, type FormEvent } from "react";
import { createTaskAction, type TaskFormState } from "@/server/actions/tasks";
import { TaskDetailFields } from "./task-fields";
import { useT } from "@/lib/i18n/client";

/** Fast capture: type + Enter. Details are optional and collapsed by default. */
export function QuickAdd({ defaultDate }: { defaultDate?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [dirty, setDirty] = useState(false); // hide a stale error once the user edits again
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<TaskFormState, FormData>(async (prev, data) => {
    const result = await createTaskAction(prev, data);
    if (result.status === "success") {
      formRef.current?.reset(); // clear only on success — keep the text if it failed
      setOpen(false);
      formRef.current?.querySelector<HTMLInputElement>("input[name=title]")?.focus();
    }
    return result;
  }, { status: "idle" });

  // Submit manually: React's automatic form reset would also wipe input on errors.
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setDirty(false);
    startTransition(() => action(data));
  };

  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};

  return (
    <form ref={formRef} onSubmit={onSubmit} onChange={() => setDirty(true)} className="nova-panel p-1.5 shadow-[0_12px_40px_rgb(0_0_0/0.25)]">
      <div className="flex items-center gap-2">
        <input
          name="title"
          required
          maxLength={200}
          autoComplete="off"
          placeholder={t("شو بدك تعمل؟")}
          aria-label={t("عنوان المهمة")}
          className="h-11 min-w-0 flex-1 bg-transparent px-3 text-[15px] outline-none"
        />
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label={t("تفاصيل إضافية")}
          className="grid size-10 place-items-center rounded-full text-faint transition-colors hover:text-foreground"
        >
          <SlidersHorizontal className="size-[17px]" strokeWidth={1.4} aria-hidden />
        </button>
        <button
          type="submit"
          disabled={pending}
          aria-label={t("أضف المهمة")}
          className="grid size-10 place-items-center rounded-full bg-accent text-accent-ink transition-[opacity,transform,box-shadow] hover:opacity-90 hover:shadow-[0_0_20px_rgb(165_151_255/0.4)] active:scale-90 disabled:opacity-60"
        >
          <Plus className="size-4" strokeWidth={1.8} aria-hidden />
        </button>
      </div>
      {/* Keep the panel mounted (hidden) so default date still submits when collapsed. */}
      <div hidden={!open} className="border-t border-line p-2 pt-3">
        <TaskDetailFields task={defaultDate ? { description: null, priority: "MEDIUM", dueLocal: { date: defaultDate, time: null }, estimatedMinutes: null, category: null } : undefined} errors={errors} />
      </div>
      {state.status === "error" && !dirty && (
        <p role="alert" className="px-2 pb-1 text-sm text-danger">
          {t(errors.title ?? state.message ?? "")}
        </p>
      )}
    </form>
  );
}
