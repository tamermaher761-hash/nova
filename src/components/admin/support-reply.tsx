"use client";

import { useState, useTransition } from "react";
import { closeSupportAction, replySupportAction, type AdminResult } from "@/server/actions/admin";

const field = "w-full min-w-0 rounded-xl border border-line bg-background/40 px-3.5 py-3 text-[14px] font-light leading-7 outline-none transition-[border-color,box-shadow] placeholder:text-faint focus:border-accent/50 focus:shadow-[0_0_0_4px_rgb(91_124_255/0.08)]";

/** The owner's answer box for one ticket. */
export function SupportReply({ id, closed }: { id: string; closed: boolean }) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<AdminResult>({ status: "idle" });
  const send = (close: boolean) =>
    start(async () => {
      const r = await replySupportAction(id, text, close);
      setMsg(r);
      if (r.status === "ok") setText("");
    });
  return (
    <div className="mt-4 space-y-2.5">
      <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} rows={3} placeholder="اكتب ردّك للشخص…" className={field} />
      <div className="flex flex-wrap items-center gap-2.5">
        <button type="button" disabled={pending || !text.trim()} onClick={() => send(false)} className="nova-cta h-10 px-6 text-[13.5px] disabled:opacity-50">
          {pending ? "…" : "ابعت الرد"}
        </button>
        <button type="button" disabled={pending || !text.trim()} onClick={() => send(true)} className="h-10 rounded-full border border-line px-5 text-[13px] font-light text-muted transition-colors hover:border-accent/40 hover:text-foreground disabled:opacity-50">
          ابعت وسكّر
        </button>
        {!closed && (
          <button type="button" disabled={pending} onClick={() => start(async () => setMsg(await closeSupportAction(id)))} className="h-10 rounded-full px-4 text-[13px] font-light text-faint transition-colors hover:text-foreground disabled:opacity-50">
            سكّر بدون رد
          </button>
        )}
        {msg.status !== "idle" && (
          <p role="status" className={`text-sm ${msg.status === "ok" ? "text-accent" : "text-danger"}`}>
            {msg.message}
          </p>
        )}
      </div>
    </div>
  );
}
