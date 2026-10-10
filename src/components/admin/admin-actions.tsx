"use client";

import { useActionState, useState, useTransition } from "react";
import { Check, X } from "lucide-react";
import { decideRequestAction, grantAction, type AdminResult } from "@/server/actions/admin";

/** Approve / reject one «I paid» request (after checking the transfer in your bank or wallet). */
export function DecideButtons({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [sent, setSent] = useState(false); // stays locked after the click until the list refreshes, so a second click can't repeat it
  const busy = pending || sent;
  const go = (approve: boolean) => {
    if (busy) return;
    setSent(true);
    start(async () => {
      try {
        await decideRequestAction(id, approve);
      } catch {
        setSent(false);
      }
    });
  };
  return (
    <div className="flex items-center gap-2">
      <button type="button" disabled={busy} onClick={() => go(true)} className="nova-cta px-5 py-2 text-[13px] disabled:opacity-60">
        <Check className="size-[14px]" strokeWidth={2.2} aria-hidden /> {busy ? "…" : "فعّل"}
      </button>
      <button type="button" disabled={busy} onClick={() => go(false)} className="grid size-9 place-items-center rounded-full border border-line text-muted transition-colors hover:border-danger/50 hover:text-danger disabled:opacity-60" aria-label="ارفض">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}

const field = "h-11 w-full min-w-0 rounded-xl border border-line bg-background/40 px-3.5 text-[14px] font-light outline-none transition-[border-color,box-shadow] focus:border-accent/50 focus:shadow-[0_0_0_4px_rgb(165_151_255/0.08)]";

/** A gift or a manual fix: Pro days and/or credits for someone, by email. */
export function GrantForm({ email }: { email?: string } = {}) {
  const [state, action, pending] = useActionState<AdminResult, FormData>(grantAction, { status: "idle" });
  return (
    <form action={action} className="grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:grid-cols-2 sm:items-end">
      <label className="flex flex-col gap-1.5 text-[12.5px] font-light text-muted">
        إيميل المستخدم
        <input name="email" type="email" dir="ltr" required placeholder="name@example.com" defaultValue={email} readOnly={Boolean(email)} className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-[12.5px] font-light text-muted">
        أيام Pro
        <input name="days" type="number" min={0} max={366} defaultValue={0} className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-[12.5px] font-light text-muted">
        رصيد
        <input name="credits" type="number" min={0} max={100000} defaultValue={0} className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-[12.5px] font-light text-muted">
        مدفوع $ (0 = هدية)
        <input name="paid" type="number" min={0} step="0.5" defaultValue={0} className={field} />
      </label>
      <button type="submit" disabled={pending} className="nova-cta h-11 px-6 text-[13.5px] disabled:opacity-60">
        {pending ? "…" : "نفّذ"}
      </button>
      {state.status !== "idle" && (
        <p role="status" className={`sm:col-span-2 lg:col-span-5 text-sm ${state.status === "ok" ? "text-accent" : "text-danger"}`}>
          {state.message}
        </p>
      )}
    </form>
  );
}
