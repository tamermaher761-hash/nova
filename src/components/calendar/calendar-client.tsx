"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Sparkles, X } from "lucide-react";
import { quickAddEventAction, restoreEventAction } from "@/server/actions/calendar";
import type { EventDTO } from "@/server/services/event.service";
import { useT } from "@/lib/i18n/client";
import { EventDialog, type DialogMode } from "./event-dialog";

type Toast = { text: string; sub?: string; undo?: () => void; tone?: "warn" };
type Api = {
  create: (date: string, time?: string | null) => void;
  edit: (event: EventDTO) => void;
  toast: (t: Toast) => void;
};
const Ctx = createContext<Api | null>(null);

/** The way to open the event dialog / show a toast from anywhere in the calendar. */
export function useCalendar(): Api {
  const api = useContext(Ctx);
  if (!api) throw new Error("useCalendar must be used inside <CalendarProvider>");
  return api;
}

/** Holds the event dialog and the «done · undo» toast for the whole calendar page. */
export function CalendarProvider({ children }: { children: React.ReactNode }) {
  const t = useT();
  const router = useRouter();
  const [mode, setMode] = useState<DialogMode | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const show = useCallback((x: Toast) => {
    setToast(x);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), x.undo || x.tone ? 8000 : 4500);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const api = useMemo<Api>(
    () => ({
      create: (date, time = null) => {
        setDialogKey((k) => k + 1);
        setMode({ kind: "create", date, time });
      },
      edit: (event) => {
        setDialogKey((k) => k + 1);
        setMode({ kind: "edit", event });
      },
      toast: show,
    }),
    [show],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      {mode && (
        <EventDialog
          key={dialogKey}
          mode={mode}
          onClose={() => setMode(null)}
          onDone={(r) => {
            if ("deleted" in r) {
              const gone = r.deleted;
              show({ text: t("انحذف: {title}", { title: gone.title }), undo: r.canUndo ? () => void restoreEventAction(gone.seriesId ?? gone.id).then(() => router.refresh()) : undefined });
            } else if (r.conflicts.length) show({ text: t("انحفظ — بس بيتعارض مع: {names}", { names: r.conflicts.map((c) => c.title).join("، ") }), tone: "warn" });
            else show({ text: t("انحفظ الموعد.") });
          }}
        />
      )}
      {toast && (
        <div role="status" className={`nova-rise fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-full border bg-surface px-5 py-3 text-sm shadow-lg md:bottom-8 ${toast.tone === "warn" ? "border-danger/40" : "border-line-strong"}`}>
          <span className="min-w-0 truncate">{toast.text}</span>
          <span className="flex shrink-0 items-center gap-2">
            {toast.undo && (
              <button
                type="button"
                onClick={() => {
                  toast.undo?.();
                  setToast(null);
                }}
                className="text-accent"
              >
                {t("تراجع")}
              </button>
            )}
            <button type="button" aria-label={t("إغلاق")} onClick={() => setToast(null)} className="grid size-6 place-items-center text-faint hover:text-foreground">
              <X className="size-4" aria-hidden />
            </button>
          </span>
        </div>
      )}
    </Ctx.Provider>
  );
}

/** «+ موعد» */
export function NewEventButton({ date }: { date: string }) {
  const t = useT();
  const cal = useCalendar();
  return (
    <button type="button" onClick={() => cal.create(date, "10:00")} className="inline-flex h-10 items-center gap-2 rounded-full bg-accent px-5 text-sm text-accent-ink transition-[opacity,box-shadow] hover:opacity-90 hover:shadow-[0_0_24px_rgb(91_124_255/0.3)]">
      <Plus className="size-4" strokeWidth={1.8} aria-hidden /> {t("موعد")}
    </button>
  );
}

/** One line: «اجتماع الأحد 10 لساعة كل أسبوع» → an event (read by a small model; clashes and open gaps come back with it). */
export function QuickAdd({ today }: { today: string }) {
  const t = useT();
  const cal = useCalendar();
  const router = useRouter();
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  const submit = () => {
    const sentence = text.trim();
    if (sentence.length < 3 || pending) return;
    setNote(null);
    start(async () => {
      const r = await quickAddEventAction(sentence);
      if (r.status === "created") {
        setText("");
        const where = `${r.event.start.date}${r.event.start.time ? ` ${r.event.start.time}` : ""}`;
        cal.toast({
          text: t("أضفت: {title} — {when}", { title: r.event.title, when: where }),
          sub: r.conflicts.length ? t("بيتعارض مع: {names}", { names: r.conflicts.map((c) => c.title).join("، ") }) : undefined,
          tone: r.conflicts.length ? "warn" : undefined,
          undo: () => void restoreOrDelete(r.event),
        });
        router.push(`/calendar?view=week&d=${r.event.start.date}`);
      } else setNote(t(r.message));
    });
  };
  const restoreOrDelete = async (e: EventDTO) => {
    const { deleteEventAction } = await import("@/server/actions/calendar");
    await deleteEventAction(e.id);
    router.refresh();
  };

  return (
    <div className="w-full">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex items-center gap-2 rounded-full border border-line bg-background/40 ps-4 pe-1.5 transition-colors focus-within:border-accent/40"
      >
        <Sparkles className={`size-4 shrink-0 ${pending ? "nova-orb text-accent" : "text-faint"}`} strokeWidth={1.5} aria-hidden />
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} aria-label={t("أضف موعد بجملة")} placeholder={t("اكتب موعدك بجملة: «اجتماع بكرا الساعة 3 لساعة»…")} className="h-11 min-w-0 flex-1 bg-transparent text-[14.5px] font-light outline-none placeholder:text-faint" data-today={today} />
        <button type="submit" disabled={pending || text.trim().length < 3} className="h-8 shrink-0 rounded-full bg-foreground px-4 text-[13px] text-background disabled:opacity-30">
          {pending ? "…" : t("أضف")}
        </button>
      </form>
      {note && (
        <p role="status" className="mt-2 ps-4 text-[13px] text-muted">
          {note}
        </p>
      )}
    </div>
  );
}
