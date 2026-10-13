"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { AlertTriangle, Repeat as RepeatIcon, Trash2, X } from "lucide-react";
import { checkSlotAction, deleteEventAction, saveEventAction, type SaveResult } from "@/server/actions/calendar";
import type { EventDTO, Scope } from "@/server/services/event.service";
import type { SlotCheck } from "@/server/calendar/smart";
import { describeRepeat, WEEKDAYS, type Repeat, type Weekday } from "@/lib/recurrence";
import { useLocale, useT } from "@/lib/i18n/client";
import { inputClass } from "@/components/settings/ui";

export type DialogMode = { kind: "create"; date: string; time: string | null } | { kind: "edit"; event: EventDTO };

const PRESETS: { min: number; label: string }[] = [
  { min: 10, label: "10 دقايق" },
  { min: 30, label: "نص ساعة" },
  { min: 60, label: "ساعة" },
  { min: 120, label: "ساعتين" },
  { min: 1440, label: "يوم" },
  { min: 2880, label: "يومين" },
];
const DAY_LABEL: Record<Weekday, string> = { MO: "اثنين", TU: "ثلاثاء", WE: "أربعاء", TH: "خميس", FR: "جمعة", SA: "سبت", SU: "أحد" };
const DURATIONS = [30, 60, 90, 120];

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMin = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const weekdayOf = (date: string): Weekday => WEEKDAYS[(new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7];

type Ends = "never" | "until" | "count";

/** Create or edit an event: time, place, repeat, reminders; shows clashes (with places it would fit) while you type. Phone: a sheet. */
export function EventDialog({ mode, onClose, onDone }: { mode: DialogMode; onClose: () => void; onDone: (r: Extract<SaveResult, { ok: true }> | { deleted: EventDTO; canUndo: boolean }) => void }) {
  const t = useT();
  const locale = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  const ev = mode.kind === "edit" ? mode.event : null;
  const series = Boolean(ev?.repeat && ev.isOccurrence); // one occurrence of a repeating event
  const startDur = ev?.endAt && !ev.allDay ? Math.round((new Date(ev.endAt).getTime() - new Date(ev.startAt).getTime()) / 60_000) : 60;

  const [title, setTitle] = useState(ev?.title ?? "");
  const [date, setDate] = useState(ev?.start.date ?? (mode.kind === "create" ? mode.date : ""));
  const [allDay, setAllDay] = useState(ev ? ev.allDay : mode.kind === "create" ? mode.time === null : false);
  const [start, setStart] = useState(ev?.start.time ?? (mode.kind === "create" ? (mode.time ?? "10:00") : "10:00"));
  const [end, setEnd] = useState(ev?.end?.time && !ev.allDay ? ev.end.time : fromMin(toMin(ev?.start.time ?? (mode.kind === "create" ? (mode.time ?? "10:00") : "10:00")) + startDur));
  const [endDate, setEndDate] = useState(ev?.end?.date ?? "");
  const [location, setLocation] = useState(ev?.location ?? "");
  const [description, setDescription] = useState(ev?.description ?? "");
  const [priority, setPriority] = useState<"LOW" | "MEDIUM" | "HIGH" | "URGENT">(ev?.priority ?? "MEDIUM");
  const [scope, setScope] = useState<Scope["mode"]>("this");
  const [reminders, setReminders] = useState<number[] | null>(ev?.reminderOffsets ?? null); // null = the default ones
  const [freq, setFreq] = useState<"NONE" | Repeat["freq"]>(ev?.repeat?.freq ?? "NONE");
  const [interval, setInterval] = useState(ev?.repeat?.interval ?? 1);
  const [days, setDays] = useState<Weekday[]>(ev?.repeat?.byDay ?? []);
  const [ends, setEnds] = useState<Ends>(ev?.repeat?.count ? "count" : ev?.repeat?.until ? "until" : "never");
  const [until, setUntil] = useState(ev?.repeat?.until ?? "");
  const [count, setCount] = useState(ev?.repeat?.count ?? 10);
  const [error, setError] = useState<string | null>(null);
  const [slot, setSlot] = useState<SlotCheck>({ conflicts: [], alternatives: [] });
  const [pending, startSave] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [delScope, setDelScope] = useState<Scope["mode"]>("this");

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const repeat: Repeat | null = useMemo(() => {
    if (freq === "NONE") return null;
    return { freq, interval: Math.max(1, interval), ...(freq === "WEEKLY" && days.length ? { byDay: days } : {}), ...(ends === "count" ? { count: Math.max(1, count) } : ends === "until" && until ? { until } : {}) };
  }, [freq, interval, days, ends, until, count]);
  const minutes = allDay ? 0 : Math.max(5, toMin(end) - toMin(start));

  // Live clash check (debounced): the same rule the AI uses.
  useEffect(() => {
    if (allDay || !date || !/^\d{2}:\d{2}$/.test(start) || minutes < 5) return;
    let alive = true;
    const timer = setTimeout(() => {
      void checkSlotAction({ date, time: start, durationMinutes: minutes, ignoreId: ev?.seriesId ?? ev?.id }).then((r) => alive && setSlot(r));
    }, 450);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [date, start, minutes, allDay, ev?.id, ev?.seriesId]);
  const clashes = allDay ? [] : slot.conflicts;

  const submit = () => {
    if (!title.trim()) return setError(t("اكتب عنوان الموعد."));
    if (!allDay && toMin(end) <= toMin(start)) return setError(t("النهاية لازم تكون بعد البداية."));
    setError(null);
    startSave(async () => {
      const r = await saveEventAction({
        id: ev?.id,
        scope: series ? { mode: scope, date: ev!.start.date } : undefined,
        title: title.trim(),
        date,
        time: allDay ? null : start,
        endTime: allDay ? null : end,
        endDate: endDate || null,
        location: location.trim(),
        description: description.trim(),
        priority,
        repeat: series && scope === "this" ? undefined : repeat,
        reminderOffsets: reminders,
      });
      if (!r.ok) return setError(t(r.error));
      onDone(r);
      ref.current?.close();
    });
  };

  const remove = () => {
    startSave(async () => {
      const r = await deleteEventAction(ev!.id, series ? { mode: delScope, date: ev!.start.date } : undefined);
      if (!r.ok) return setError(t(r.error));
      onDone({ deleted: ev!, canUndo: r.canUndo });
      ref.current?.close();
    });
  };

  const chip = (on: boolean) => `h-9 rounded-full border px-3.5 text-[13px] font-light transition-colors ${on ? "border-accent/50 bg-accent/15 text-foreground" : "border-line text-muted hover:border-line-strong hover:text-foreground"}`;
  const label = "flex flex-col gap-1.5 text-[13px] font-light text-muted";
  const field = `${inputClass} h-11 w-full`;
  const scopes: [Scope["mode"], string][] = [
    ["this", t("هالمرة بس")],
    ["following", t("هالمرة وكل اللي بعدها")],
    ["all", t("كل المرات")],
  ];

  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current?.close()} className="m-0 mt-auto w-full max-w-none rounded-t-3xl bg-background p-0 text-foreground backdrop:bg-black/50 md:m-auto md:max-w-xl md:rounded-2xl">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex max-h-[90dvh] flex-col"
      >
        <div className="flex items-center justify-between border-b border-line p-4">
          <h2 className="text-[16px] font-medium">{ev ? t("تعديل الموعد") : t("موعد جديد")}</h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label={t("إغلاق")} className="grid size-10 place-items-center rounded-xl hover:bg-raised">
            <X className="size-5" aria-hidden />
          </button>
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto p-4">
          {series && (
            <div className="rounded-2xl border border-line p-3">
              <p className="mb-2 flex items-center gap-2 text-[13px] text-muted">
                <RepeatIcon className="size-4 text-accent" aria-hidden /> {ev!.repeatText}
              </p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("شو بدك تعدّل؟")}>
                {scopes.map(([m, l]) => (
                  <button key={m} type="button" role="radio" aria-checked={scope === m} onClick={() => setScope(m)} className={chip(scope === m)}>
                    {l}
                  </button>
                ))}
              </div>
            </div>
          )}
          {ev?.exception && <p className="text-[12.5px] text-faint">{t("هالموعد معدّل لحاله عن السلسلة.")}</p>}

          <label className={label}>
            {t("العنوان")}
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus placeholder={t("مثلاً: محاضرة فيزياء")} className={field} />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>
              {t("اليوم")}
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={series && scope === "all"} dir="ltr" className={`${field} disabled:opacity-50`} />
            </label>
            <label className="flex cursor-pointer items-center gap-3 self-end pb-3 text-[14px] font-light">
              <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} className="size-4 accent-[#5b7cff]" />
              {t("طول اليوم")}
            </label>
          </div>

          {allDay && (
            <label className={label}>
              {t("لحد يوم (اختياري)")}
              <input type="date" value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} dir="ltr" className={field} />
            </label>
          )}

          {!allDay && (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3">
                <label className={label}>
                  {t("من")}
                  <input
                    type="time"
                    value={start}
                    onChange={(e) => {
                      const keep = Math.max(5, toMin(end) - toMin(start));
                      setStart(e.target.value);
                      if (/^\d{2}:\d{2}$/.test(e.target.value)) setEnd(fromMin(toMin(e.target.value) + keep)); // moving the start keeps the length
                    }}
                    dir="ltr"
                    className={field}
                  />
                </label>
                <label className={label}>
                  {t("إلى")}
                  <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} dir="ltr" className={field} />
                </label>
              </div>
              <div className="flex flex-wrap gap-2" aria-label={t("المدة")}>
                {DURATIONS.map((d) => (
                  <button key={d} type="button" onClick={() => setEnd(fromMin(toMin(start) + d))} className={chip(minutes === d)}>
                    {d < 60 ? t("{n} د", { n: d }) : d === 60 ? t("ساعة") : d === 90 ? t("ساعة ونص") : t("ساعتين")}
                  </button>
                ))}
              </div>
            </div>
          )}

          {clashes.length > 0 && (
            <div role="status" className="rounded-2xl border border-danger/40 bg-danger/[0.06] p-3 text-[13px]">
              <p className="flex items-center gap-2 text-danger">
                <AlertTriangle className="size-4" aria-hidden />
                {t("بيتعارض مع: {names}", { names: clashes.map((c) => `${c.title} (${c.start}${c.end ? `–${c.end}` : ""})`).join("، ") })}
              </p>
              {slot.alternatives.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="text-muted">{t("أوقات فاضية:")}</span>
                  {slot.alternatives.map((a) => (
                    <button
                      key={`${a.date}${a.start}`}
                      type="button"
                      onClick={() => {
                        setDate(a.date);
                        setStart(a.start);
                        setEnd(fromMin(toMin(a.start) + Math.max(15, minutes)));
                      }}
                      className={chip(false)}
                    >
                      {a.date !== date ? `${a.date.slice(5)} · ` : ""}
                      {a.start}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <label className={label}>
            {t("المكان")}
            <input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={200} className={field} />
          </label>

          <details className="rounded-2xl border border-line px-4 py-3" open={freq !== "NONE"}>
            <summary className="flex cursor-pointer list-none items-center gap-2 text-[14px] font-light [&::-webkit-details-marker]:hidden">
              <RepeatIcon className="size-4 text-accent" aria-hidden /> {t("تكرار")}
              <span className="ms-auto text-[12.5px] text-faint">{repeat ? describeRepeat(repeat, locale === "en" ? "en" : "ar", { date, time: allDay ? null : start }, "UTC") : t("ما بيتكرر")}</span>
            </summary>
            {series && scope === "this" ? (
              <p className="mt-3 text-[13px] text-muted">{t("اختار «كل المرات» أو «هالمرة وكل اللي بعدها» لتغيّر التكرار.")}</p>
            ) : (
              <div className="mt-4 flex flex-col gap-3">
                <div className="flex flex-wrap gap-2">
                  {(["NONE", "DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => {
                        setFreq(f);
                        if (f === "WEEKLY" && !days.length && date) setDays([weekdayOf(date)]);
                      }}
                      className={chip(freq === f)}
                    >
                      {f === "NONE" ? t("ما بيتكرر") : f === "DAILY" ? t("يومي") : f === "WEEKLY" ? t("أسبوعي") : f === "MONTHLY" ? t("شهري") : t("سنوي")}
                    </button>
                  ))}
                </div>
                {freq !== "NONE" && (
                  <>
                    <label className="flex items-center gap-3 text-[13.5px] font-light text-muted">
                      {t("كل")}
                      <input type="number" min={1} max={99} value={interval} onChange={(e) => setInterval(Number(e.target.value) || 1)} dir="ltr" className={`${field} w-20`} />
                      {freq === "DAILY" ? t("يوم") : freq === "WEEKLY" ? t("أسبوع") : freq === "MONTHLY" ? t("شهر") : t("سنة")}
                    </label>
                    {freq === "WEEKLY" && (
                      <div className="flex flex-wrap gap-2" aria-label={t("أيام الأسبوع")}>
                        {WEEKDAYS.map((d) => (
                          <button key={d} type="button" aria-pressed={days.includes(d)} onClick={() => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]))} className={chip(days.includes(d))}>
                            {t(DAY_LABEL[d])}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      {(["never", "until", "count"] as const).map((e) => (
                        <button key={e} type="button" onClick={() => setEnds(e)} className={chip(ends === e)}>
                          {e === "never" ? t("بدون نهاية") : e === "until" ? t("لحد تاريخ") : t("عدد مرات")}
                        </button>
                      ))}
                      {ends === "until" && <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} dir="ltr" className={`${field} w-44`} />}
                      {ends === "count" && <input type="number" min={1} max={1000} value={count} onChange={(e) => setCount(Number(e.target.value) || 1)} dir="ltr" className={`${field} w-24`} />}
                    </div>
                  </>
                )}
              </div>
            )}
          </details>

          <details className="rounded-2xl border border-line px-4 py-3">
            <summary className="flex cursor-pointer list-none items-center gap-2 text-[14px] font-light [&::-webkit-details-marker]:hidden">
              {t("تذكيرات")}
              <span className="ms-auto text-[12.5px] text-faint">{reminders === null ? t("الافتراضية") : reminders.length ? t("{n} تذكير", { n: reminders.length }) : t("بدون")}</span>
            </summary>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={() => setReminders(null)} className={chip(reminders === null)}>
                {t("الافتراضية")}
              </button>
              <button type="button" onClick={() => setReminders([])} className={chip(reminders?.length === 0)}>
                {t("بدون تذكير")}
              </button>
              {PRESETS.map((p) => (
                <button key={p.min} type="button" aria-pressed={reminders?.includes(p.min) ?? false} onClick={() => setReminders((cur) => (cur?.includes(p.min) ? cur.filter((x) => x !== p.min) : [...(cur ?? []), p.min].sort((a, b) => b - a)))} className={chip(reminders?.includes(p.min) ?? false)}>
                  {t("قبل {when}", { when: t(p.label) })}
                </button>
              ))}
            </div>
          </details>

          <label className={label}>
            {t("ملاحظات")}
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={2000} className={`${inputClass} h-auto py-3`} />
          </label>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("الأهمية")}>
            {(["LOW", "MEDIUM", "HIGH", "URGENT"] as const).map((p) => (
              <button key={p} type="button" role="radio" aria-checked={priority === p} onClick={() => setPriority(p)} className={chip(priority === p)}>
                {p === "LOW" ? t("عادي") : p === "MEDIUM" ? t("متوسط") : p === "HIGH" ? t("مهم") : t("عاجل")}
              </button>
            ))}
          </div>

          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t border-line p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {confirmDelete && series && (
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("شو بدك تحذف؟")}>
              {scopes.map(([m, l]) => (
                <button key={m} type="button" role="radio" aria-checked={delScope === m} onClick={() => setDelScope(m)} className={chip(delScope === m)}>
                  {l}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button type="submit" disabled={pending} className="h-11 flex-1 rounded-xl bg-foreground font-medium text-background disabled:opacity-60">
              {pending ? t("عم نحفظ…") : clashes.length ? t("احفظ مع التعارض") : t("حفظ")}
            </button>
            {ev && (
              <button type="button" onClick={() => (confirmDelete ? remove() : setConfirmDelete(true))} disabled={pending} className={`inline-flex h-11 items-center gap-2 rounded-xl px-4 text-sm transition ${confirmDelete ? "bg-danger text-[#2a0f0b]" : "text-danger hover:bg-danger/10"}`}>
                <Trash2 className="size-4" aria-hidden /> {confirmDelete ? t("متأكد؟ احذف") : t("حذف")}
              </button>
            )}
          </div>
        </div>
      </form>
    </dialog>
  );
}
