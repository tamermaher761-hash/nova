"use client";

import { useState, useTransition } from "react";
import { Check, RotateCcw, Trash2 } from "lucide-react";
import { clearErrorsAction, deleteErrorAction, resolveErrorAction } from "@/server/actions/admin";

const btn = "inline-flex h-9 items-center gap-2 rounded-full border border-line px-4 text-[12.5px] font-light text-muted transition-colors hover:border-line-strong hover:text-foreground disabled:opacity-50";

/** Mark solved / reopen, and delete, for one problem. */
export function ErrorRowActions({ id, resolved }: { id: string; resolved: boolean }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={pending} onClick={() => start(() => resolveErrorAction(id, !resolved))} className={btn}>
        {resolved ? <RotateCcw className="size-3.5" aria-hidden /> : <Check className="size-3.5" aria-hidden />}
        {resolved ? "أعد فتحها" : "انحلّت"}
      </button>
      <button type="button" disabled={pending} onClick={() => start(() => deleteErrorAction(id))} className={`${btn} hover:!border-danger/50 hover:!text-danger`}>
        <Trash2 className="size-3.5" aria-hidden /> احذف
      </button>
    </div>
  );
}

/** Clear the solved ones, or everything (asks twice). */
export function ClearErrors() {
  const [pending, start] = useTransition();
  const [sure, setSure] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={pending} onClick={() => start(() => clearErrorsAction("resolved"))} className={btn}>
        امسح المحلولة
      </button>
      {sure ? (
        <button type="button" disabled={pending} onClick={() => start(async () => { await clearErrorsAction("all"); setSure(false); })} className={`${btn} !border-danger/50 !text-danger`}>
          أكيد؟ امسح الكل
        </button>
      ) : (
        <button type="button" onClick={() => setSure(true)} className={btn}>
          امسح الكل
        </button>
      )}
    </div>
  );
}
