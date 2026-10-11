"use client";

import { Brain, ClipboardCheck, GraduationCap, Globe } from "lucide-react";
import { useT } from "@/lib/i18n/client";

export type PickedMode = "deep" | "live" | "lesson" | "exam";

const MODES: { id: PickedMode; label: string; hint: string; icon: typeof Brain }[] = [
  { id: "deep", label: "فكّر بعمق", hint: "تفكير أطول وأدق للأسئلة الصعبة", icon: Brain },
  { id: "live", label: "ابحث بالنت", hint: "معلومات حيّة: أسعار، أخبار، نتائج", icon: Globe },
  { id: "lesson", label: "اشرحلي", hint: "شرح مدرّس خطوة خطوة بأمثلة", icon: GraduationCap },
  { id: "exam", label: "امتحنّي", hint: "أسئلة واحد واحد وتصحيح", icon: ClipboardCheck },
];

/** Pills above the message box: pick how the next message should be answered (one message only, then it resets). */
export function ModeChips({ value, onChange }: { value: PickedMode | null; onChange: (m: PickedMode | null) => void }) {
  const t = useT();
  return (
    <div role="group" aria-label={t("طريقة الجواب")} className="nova-scroll flex gap-1.5 overflow-x-auto px-3.5 pt-3">
      {MODES.map(({ id, label, hint, icon: Icon }) => {
        const on = value === id;
        return (
          <button
            key={id}
            type="button"
            title={t(hint)}
            aria-pressed={on}
            onClick={() => onChange(on ? null : id)}
            className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] md:h-8 md:px-3 font-light transition-[background-color,border-color,color,transform] duration-200 active:scale-95 ${on ? "border-accent/50 bg-accent/15 text-foreground" : "border-line text-muted hover:border-line-strong hover:text-foreground"}`}
          >
            <Icon className={`size-[14px] transition-colors ${on ? "text-accent" : ""}`} strokeWidth={1.6} aria-hidden />
            {t(label)}
          </button>
        );
      })}
    </div>
  );
}
