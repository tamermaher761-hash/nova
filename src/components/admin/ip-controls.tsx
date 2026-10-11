"use client";

import { useActionState, useState, useTransition } from "react";
import { Unlock } from "lucide-react";
import { blockIpAction, unblockIpAction, type AdminResult } from "@/server/actions/admin";

const field = "h-10 min-w-0 rounded-xl border border-line bg-background/40 px-3.5 text-[13.5px] font-light outline-none transition-[border-color,box-shadow] focus:border-accent/50 focus:shadow-[0_0_0_4px_rgb(91_124_255/0.08)]";

/** Block an address by hand. */
export function BlockIpForm() {
  const [state, action, pending] = useActionState<AdminResult, FormData>(blockIpAction, { status: "idle" });
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <label className="flex flex-col gap-1.5 text-[12.5px] font-light text-muted">
        عنوان IP
        <input name="ip" dir="ltr" required placeholder="203.0.113.7" className={`${field} w-44`} />
      </label>
      <label className="flex flex-col gap-1.5 text-[12.5px] font-light text-muted">
        لمدة (ساعات)
        <input name="hours" type="number" min={0} placeholder="فاضي = دائم" className={`${field} w-32`} />
      </label>
      <label className="flex min-w-40 flex-1 flex-col gap-1.5 text-[12.5px] font-light text-muted">
        السبب
        <input name="reason" maxLength={120} placeholder="اختياري" className={field} />
      </label>
      <button type="submit" disabled={pending} className="nova-cta h-10 px-6 text-[13.5px] disabled:opacity-60">
        {pending ? "…" : "احظر"}
      </button>
      {state.status !== "idle" && (
        <p role="status" className={`w-full text-sm ${state.status === "ok" ? "text-accent" : "text-danger"}`}>
          {state.message}
        </p>
      )}
    </form>
  );
}

export function UnblockButton({ ip }: { ip: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState(false);
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          try {
            await unblockIpAction(ip);
          } catch {
            setErr(true);
          }
        })
      }
      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-[12px] font-light text-muted transition-colors hover:border-accent/40 hover:text-foreground disabled:opacity-50"
    >
      <Unlock className="size-3.5" aria-hidden /> {err ? "فشل" : "فك الحظر"}
    </button>
  );
}
