"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Ban, CircleCheck, Coins, Crown, LogOut, RotateCcw, Trash2 } from "lucide-react";
import { deleteUserAction, removeProAction, resetTodayAction, revokeSessionsAction, setCreditsAction, suspendUserAction, unsuspendUserAction, type AdminResult } from "@/server/actions/admin";

const field = "h-10 min-w-0 rounded-xl border border-line bg-background/40 px-3.5 text-[13.5px] font-light outline-none transition-[border-color,box-shadow] focus:border-accent/50 focus:shadow-[0_0_0_4px_rgb(91_124_255/0.08)]";
const btn = "inline-flex h-10 items-center gap-2 rounded-full border border-line px-4 text-[13px] font-light text-muted transition-colors hover:border-accent/40 hover:text-foreground disabled:opacity-50";

/** Everything you can do to one account, each action answering in a line under the buttons. */
export function UserControls({ id, email, plan, packCredits, suspended, isAdmin }: { id: string; email: string; plan: "FREE" | "PRO"; packCredits: number; suspended: boolean; isAdmin: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<AdminResult>({ status: "idle" });
  const [credits, setCredits] = useState(String(packCredits));
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState("");
  const [armed, setArmed] = useState(false);

  const run = (fn: () => Promise<AdminResult>, after?: () => void) =>
    start(async () => {
      try {
        const r = await fn();
        setResult(r);
        if (r.status === "ok") after?.();
      } catch {
        setResult({ status: "error", message: "صار خطأ. جرّب كمان مرة." });
      }
    });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2.5">
        <button type="button" disabled={pending} onClick={() => run(() => resetTodayAction(id))} className={btn}>
          <RotateCcw className="size-[14px]" aria-hidden /> رجّع رصيد هالفترة
        </button>
        {plan === "PRO" && (
          <button type="button" disabled={pending} onClick={() => run(() => removeProAction(id))} className={btn}>
            <Crown className="size-[14px]" aria-hidden /> ألغِ Pro
          </button>
        )}
        <button type="button" disabled={pending} onClick={() => run(() => revokeSessionsAction(id))} className={btn}>
          <LogOut className="size-[14px]" aria-hidden /> سجّل خروجه من كل الأجهزة
        </button>
      </div>

      <form
        className="flex flex-wrap items-center gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => setCreditsAction(id, Number(credits)));
        }}
      >
        <label className="flex items-center gap-2 text-[13px] font-light text-muted">
          <Coins className="size-[14px]" aria-hidden /> الرصيد المشترى
          <input type="number" min={0} value={credits} onChange={(e) => setCredits(e.target.value)} className={`${field} w-28 tabular-nums`} />
        </label>
        <button type="submit" disabled={pending} className={btn}>
          عيّن
        </button>
      </form>

      {!isAdmin && (
        <div className="space-y-4 border-t border-line pt-6">
          {suspended ? (
            <button type="button" disabled={pending} onClick={() => run(() => unsuspendUserAction(id))} className={btn}>
              <CircleCheck className="size-[14px]" aria-hidden /> رجّع الحساب
            </button>
          ) : (
            <form
              className="flex flex-wrap items-center gap-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => suspendUserAction(id, reason));
              }}
            >
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="سبب الإيقاف (اختياري)" maxLength={200} className={`${field} min-w-52 flex-1`} />
              <button type="submit" disabled={pending} className={`${btn} hover:border-danger/50 hover:text-danger`}>
                <Ban className="size-[14px]" aria-hidden /> أوقف الحساب
              </button>
            </form>
          )}

          {!armed ? (
            <button type="button" onClick={() => setArmed(true)} className="text-[13px] font-light text-faint underline decoration-faint underline-offset-4 transition-colors hover:text-danger">
              حذف الحساب نهائياً…
            </button>
          ) : (
            <form
              className="nova-rise flex flex-wrap items-center gap-2.5 rounded-2xl border border-danger/30 p-4"
              onSubmit={(e) => {
                e.preventDefault();
                run(
                  () => deleteUserAction(id, confirm),
                  () => router.replace("/admin/users"),
                );
              }}
            >
              <p className="basis-full text-[13px] font-light leading-relaxed text-muted">
                بينحذف الحساب وكل محادثاته وذاكرته ومهامه، وما في رجعة. اكتب{" "}
                <span dir="ltr" className="text-foreground">
                  {email}
                </span>{" "}
                للتأكيد.
              </p>
              <input dir="ltr" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={email} className={`${field} min-w-52 flex-1`} />
              <button type="submit" disabled={pending || confirm.trim().toLowerCase() !== email.toLowerCase()} className={`${btn} border-danger/40 text-danger`}>
                <Trash2 className="size-[14px]" aria-hidden /> احذف
              </button>
              <button
                type="button"
                onClick={() => {
                  setArmed(false);
                  setConfirm("");
                }}
                className={btn}
              >
                تراجع
              </button>
            </form>
          )}
        </div>
      )}

      {result.status !== "idle" && (
        <p role="status" className={`text-sm ${result.status === "ok" ? "text-accent" : "text-danger"}`}>
          {result.message}
        </p>
      )}
    </div>
  );
}
