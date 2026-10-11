"use client";

import { useActionState, useEffect, useState } from "react";
import { saveAssistantName, type InstructionsState } from "@/server/actions/preferences";
import { setAssistantName } from "@/lib/assistant-name";
import { Block, Panel, inputClass, primaryButton } from "./ui";
import { useT } from "@/lib/i18n/client";

/** "What do you want to call your AI?" — shown everywhere instead of Oplex, and the AI answers to it. */
export function AssistantName({ initial }: { initial: string }) {
  const t = useT();
  const [state, action, pending] = useActionState<InstructionsState, FormData>(saveAssistantName, { status: "idle" });
  const [name, setName] = useState(initial);
  useEffect(() => {
    if (state.status === "success") setAssistantName(name);
  }, [state, name]);
  return (
    <form action={action}>
      <Panel>
        <Block title={t("اسم مساعدك")} hint={t("سمّيه شو ما بدك. بيظهر هالاسم بكل التطبيق وهو بيعرف حاله فيه. اتركه فاضي لترجع «Oplex».")}>
      <div className="flex flex-wrap items-center gap-3">
        <input
          name="assistantName"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={24}
          placeholder="Oplex"
          aria-label={t("اسم المساعد")}
          className={`${inputClass} w-56`}
        />
        <button type="submit" disabled={pending} className={primaryButton}>
          {pending ? t("عم بحفظ…") : t("احفظ")}
        </button>
        {state.status === "success" && <span className="nova-fade text-sm text-muted">{t("انحفظ ✓")}</span>}
        {state.status === "error" && <span className="text-sm text-danger">{t(state.message)}</span>}
      </div>
        </Block>
      </Panel>
    </form>
  );
}
