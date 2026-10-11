"use client";

import { useState } from "react";
import { Check, Copy, Pencil, RotateCcw, Square, Volume2 } from "lucide-react";
import { useT } from "@/lib/i18n/client";

const btn =
  "grid size-7 place-items-center rounded-full text-faint transition-colors duration-200 hover:bg-foreground/[0.07] hover:text-foreground disabled:opacity-30";

/** Quiet icon row under a message: copy · read aloud · answer again · edit. Visible on hover (always on touch screens). */
export function MessageActions({
  text,
  speaking,
  onSpeak,
  onRegenerate,
  onEdit,
  disabled,
}: {
  text: string;
  speaking?: boolean;
  onSpeak?: () => void;
  onRegenerate?: () => void;
  onEdit?: () => void;
  disabled?: boolean;
}) {
  const tx = useT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked — nothing to do */
    }
  };
  return (
    <div className="-ms-1.5 flex items-center gap-0.5 opacity-0 transition-opacity duration-200 focus-within:opacity-100 group-hover/msg:opacity-100 [@media(hover:none)]:opacity-100">
      <button type="button" onClick={copy} className={btn} aria-label={tx("نسخ")} title={copied ? tx("تم النسخ") : tx("نسخ")}>
        {copied ? <Check className="size-[14px] text-accent" strokeWidth={2} aria-hidden /> : <Copy className="size-[14px]" strokeWidth={1.6} aria-hidden />}
      </button>
      {onSpeak && (
        <button type="button" onClick={onSpeak} className={btn} aria-label={speaking ? tx("إيقاف القراءة") : tx("اقرأها بصوت")} title={speaking ? tx("إيقاف القراءة") : tx("اقرأها بصوت")}>
          {speaking ? <Square className="size-[12px] fill-current text-accent" aria-hidden /> : <Volume2 className="size-[15px]" strokeWidth={1.6} aria-hidden />}
        </button>
      )}
      {onRegenerate && (
        <button type="button" onClick={onRegenerate} disabled={disabled} className={btn} aria-label={tx("جاوب مرة ثانية")} title={tx("جاوب مرة ثانية")}>
          <RotateCcw className="size-[14px]" strokeWidth={1.6} aria-hidden />
        </button>
      )}
      {onEdit && (
        <button type="button" onClick={onEdit} disabled={disabled} className={btn} aria-label={tx("عدّل الرسالة")} title={tx("عدّل الرسالة")}>
          <Pencil className="size-[14px]" strokeWidth={1.6} aria-hidden />
        </button>
      )}
    </div>
  );
}

/** Follow-up taps under Oplex's last answer — plain text, one tap sends it. */
export function QuickReplies({ items, onPick }: { items: string[]; onPick: (t: string) => void }) {
  if (!items.length) return null;
  return (
    <div className="nova-fade flex flex-wrap gap-x-5 gap-y-1 pt-1">
      {items.map((t) => (
        <button key={t} type="button" onClick={() => onPick(t)} className="text-[13.5px] font-light text-muted transition-colors duration-200 hover:text-accent">
          {t}
        </button>
      ))}
    </div>
  );
}

/** Deterministic (no LLM, no tokens): suggestions that fit what the last exchange was about. */
export function quickRepliesFor(kind: { math: boolean; lesson: boolean; photos: boolean }): string[] {
  if (kind.math) return ["اشرحلي الخطوة الأخيرة أكثر", "اعطيني تمرين مشابه", "حلّها بطريقة ثانية"];
  if (kind.lesson) return ["اختبرني بأسئلة", "لخّصلي إياه بنقاط", "اعطيني مثال ثاني"];
  if (kind.photos) return ["اشرح أكثر", "وين الغلط؟", "لخّص اللي بالصور"];
  return [];
}
