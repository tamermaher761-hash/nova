"use client";

import { useActionState, useState } from "react";
import { saveCustomInstructions, type InstructionsState } from "@/server/actions/preferences";
import { Block, Panel, primaryButton } from "./ui";
import { useT } from "@/lib/i18n/client";

const MAX = 800;
const IDEAS = ["جاوبني بالأردنية وباختصار", "أنا طالب هندسة سنة رابعة، اشرحلي بمستوى جامعي", "ما تستعمل إيموجي", "لما أسأل عن حل، اعطيني الجواب أولًا بعدين الشرح"];

/** "How should Oplex talk to you / what should it know?" — the user's own words, sent with every conversation. */
export function CustomInstructions({ initial }: { initial: string }) {
  const tx = useT();
  const [state, action, pending] = useActionState<InstructionsState, FormData>(saveCustomInstructions, { status: "idle" });
  const [text, setText] = useState(initial);
  return (
    <form action={action}>
      <Panel>
        <Block title={tx("تعليمات خاصة")} hint={tx("قلّ لـ Oplex كيف بدك ياه يحكي معك وشو لازم يعرف عنك. بينطبق على كل محادثاتك.")}>
      <div className="flex flex-col gap-4">
      <textarea
        name="customInstructions"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={MAX}
        rows={5}
        placeholder={tx("مثال: أنا طالب هندسة، جاوبني باختصار وبالأردنية، وإذا سألتك مسألة اعطيني الحل أولًا…")}
        className="w-full resize-y rounded-xl border border-line bg-background/40 px-4 py-3 text-[15px] font-light leading-7 outline-none transition-[border-color,box-shadow] duration-300 placeholder:text-faint focus:border-accent/40 focus:shadow-[0_0_0_4px_rgb(91_124_255/0.07)]"
      />
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {IDEAS.map((idea) => (
          <button key={idea} type="button" onClick={() => setText((cur) => (cur ? `${cur}\n${tx(idea)}` : tx(idea)).slice(0, MAX))} className="min-h-9 py-1.5 text-[13px] font-light text-muted transition-colors hover:text-accent">
            + {tx(idea)}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-4">
        <button type="submit" disabled={pending} className={primaryButton}>
          {pending ? tx("عم بحفظ…") : tx("احفظ")}
        </button>
        <span className="text-xs tabular-nums text-faint">
          {text.length}/{MAX}
        </span>
        {state.status === "success" && <span className="nova-fade text-sm text-muted">{tx("انحفظ ✓ — بينطبق من الرسالة الجاية")}</span>}
        {state.status === "error" && <span className="text-sm text-danger">{tx(state.message)}</span>}
      </div>
      </div>
        </Block>
      </Panel>
    </form>
  );
}
