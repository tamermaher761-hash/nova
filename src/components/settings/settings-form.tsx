"use client";

import { startTransition, useActionState, useState, useSyncExternalStore, type FormEvent } from "react";
import { Check } from "lucide-react";
import { saveSettings, type SettingsState } from "@/server/actions/preferences";
import { Block, Panel, SwitchControl, inputClass, primaryButton } from "./ui";
import { useT } from "@/lib/i18n/client";

export type SettingsInitial = {
  timezone: string;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  dailyBriefingEnabled: boolean;
  dailyBriefingTime: string;
  maxProactivePerDay: number;
  confirmationMode: "ALWAYS_ASK" | "SMART" | "MINIMAL";
};

const CONFIRMATION_OPTIONS = [
  { value: "ALWAYS_ASK", label: "اسألني قبل أي تغيير", hint: "كل تعديل بدّه موافقتك." },
  { value: "SMART", label: "بس بالأشياء المهمة", hint: "الحذف والتغييرات الكبيرة. الباقي بينفّذه مباشرة." },
  { value: "MINIMAL", label: "بس قبل الحذف", hint: "كل شي ينفّذ مباشرة إلا الحذف." },
] as const;

/** Time, quiet hours, the daily briefing, how many nudges per day, and when Oplex must ask first — one form, one save. */
export function SettingsForm({ initial }: { initial: SettingsInitial }) {
  const t = useT();
  const [state, action, pending] = useActionState<SettingsState, FormData>(saveSettings, { status: "idle" });
  const [timezone, setTimezone] = useState(initial.timezone);
  const [quietOn, setQuietOn] = useState(initial.quietHoursEnabled);
  const [briefingOn, setBriefingOn] = useState(initial.dailyBriefingEnabled);
  const [mode, setMode] = useState(initial.confirmationMode);

  // Browser-only values read via useSyncExternalStore → no hydration mismatch
  // (server renders just the saved zone; the client fills in the full list).
  const allZones = useSyncExternalStore(noopSubscribe, getAllZones, () => null);
  const deviceTz = useSyncExternalStore(noopSubscribe, getDeviceTz, () => null);
  const timezones = allZones?.includes(initial.timezone) ? allZones : [initial.timezone, ...(allZones ?? [])];
  // Manual submit: no automatic form reset (keeps what the user typed on error).
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  };
  const err = state.status === "error" ? state.fieldErrors ?? {} : {};

  return (
    <form onSubmit={onSubmit}>
      {/* the switches live outside the visible markup of a checkbox, so they post their value through hidden inputs */}
      {quietOn && <input type="hidden" name="quietHoursEnabled" value="on" />}
      {briefingOn && <input type="hidden" name="dailyBriefingEnabled" value="on" />}
      <input type="hidden" name="confirmationMode" value={mode} />

      <Panel className="divide-y divide-line overflow-hidden">
        <Block title={t("المنطقة الزمنية")} hint={t("كل المواعيد والتذكيرات بتنحسب حسبها.")}>
          <select name="timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} dir="ltr" className={`${inputClass} w-full`}>
            {timezones.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
          {deviceTz && deviceTz !== timezone && (
            <button type="button" onClick={() => setTimezone(deviceTz)} className="mt-2 text-sm text-muted underline decoration-faint underline-offset-4 hover:text-foreground">
              {t("استخدم توقيت جهازي ({tz})", { tz: deviceTz })}
            </button>
          )}
          <FieldError msg={err.timezone} />
        </Block>

        <Block title={t("أوقات الهدوء")} hint={t("ما في إشعارات بهالوقت. التذكيرات بتتأجل لآخره، ما بتنحذف.")}>
          <div className="flex items-center gap-4">
            <SwitchControl on={quietOn} onChange={setQuietOn} label={t("أوقات الهدوء")} />
            <span className="text-sm text-muted">{quietOn ? t("مفعّلة") : t("مطفية")}</span>
          </div>
          <Reveal open={quietOn}>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 pt-4">
              <TimeField name="quietHoursStart" label={t("من")} defaultValue={initial.quietHoursStart} error={err.quietHoursStartMinute} />
              <TimeField name="quietHoursEnd" label={t("لـ")} defaultValue={initial.quietHoursEnd} error={err.quietHoursEndMinute} />
            </div>
          </Reveal>
        </Block>

        <Block title={t("الملخص اليومي")} hint={t("ملخص يومك (مواعيد، مهام، أولويات) بوقت ثابت كل يوم.")}>
          <div className="flex items-center gap-4">
            <SwitchControl on={briefingOn} onChange={setBriefingOn} label={t("الملخص اليومي")} />
            <span className="text-sm text-muted">{briefingOn ? t("مفعّل") : t("مطفي")}</span>
          </div>
          <Reveal open={briefingOn}>
            <div className="max-w-[50%] pt-4">
              <TimeField name="dailyBriefingTime" label={t("الوقت")} defaultValue={initial.dailyBriefingTime} error={err.dailyBriefingMinute} />
            </div>
          </Reveal>
        </Block>

        <Block title={t("كمية الإشعارات")} hint={t("أقصى عدد إشعارات استباقية باليوم. الزيادة بتندمج أو بتتأجل.")}>
          <input type="number" name="maxProactivePerDay" min={1} max={30} defaultValue={initial.maxProactivePerDay} inputMode="numeric" className={`${inputClass} w-28`} />
          <FieldError msg={err.maxProactivePerDay} />
        </Block>

        <Block title={t("التأكيد قبل التنفيذ")} hint={t("إمتى Oplex لازم يستأذنك قبل ما يغيّر بياناتك.")}>
          <div role="radiogroup" aria-label={t("التأكيد قبل التنفيذ")} className="flex flex-col gap-2">
            {CONFIRMATION_OPTIONS.map((o) => {
              const on = mode === o.value;
              return (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setMode(o.value)}
                  className={`group flex items-center gap-4 rounded-xl border px-4 py-3 text-start transition-[border-color,background-color,box-shadow] duration-300 ${on ? "border-accent/40 bg-accent/[0.05] shadow-[0_0_0_4px_rgb(91_124_255/0.05)]" : "border-line hover:border-line-strong"}`}
                >
                  <span className={`grid size-5 shrink-0 place-items-center rounded-full border transition-colors duration-300 ${on ? "border-accent bg-accent text-accent-ink" : "border-line-strong"}`}>
                    <Check className={`size-3 transition-[transform,opacity] duration-300 ${on ? "scale-100 opacity-100" : "scale-50 opacity-0"}`} strokeWidth={3} aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[14.5px]">{t(o.label)}</span>
                    <span className="mt-0.5 block text-[12.5px] font-light text-faint">{t(o.hint)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Block>
      </Panel>

      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 mt-6 flex w-fit items-center gap-4 rounded-full border border-line bg-background/80 p-1.5 pe-5 shadow-[0_10px_40px_rgb(0_0_0/0.4)] backdrop-blur-xl md:bottom-4">
        <button type="submit" disabled={pending} className={`${primaryButton} h-11 px-8`}>
          {pending ? t("عم نحفظ…") : t("حفظ")}
        </button>
        <p role="status" aria-live="polite" className="text-sm">
          {state.status === "success" && (
            <span key={state.savedAt} className="nova-pop inline-flex items-center gap-1.5 text-muted">
              <Check className="size-4 text-accent" strokeWidth={2.2} aria-hidden /> {t("انحفظت")}
            </span>
          )}
          {state.status === "error" && <span className="nova-rise text-danger">{t(state.message)}</span>}
        </p>
      </div>
    </form>
  );
}

/** Opens and closes smoothly (height + fade) instead of popping — the content is always in the page, so the fields keep their values. */
function Reveal({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <div className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`} aria-hidden={!open} inert={!open}>
      <div className="overflow-hidden">{children}</div>
    </div>
  );
}

const noopSubscribe = () => () => {};
let zonesCache: string[] | null = null;
const getAllZones = () => (zonesCache ??= Intl.supportedValuesOf("timeZone"));
const getDeviceTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function TimeField({ name, label, defaultValue, error }: { name: string; label: string; defaultValue: string; error?: string }) {
  const t = useT();
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-sm">
      {label}
      <input type="time" name={name} defaultValue={defaultValue} dir="ltr" className={`${inputClass} min-w-0`} />
      <FieldError msg={error ? t(error) : error} />
    </label>
  );
}

function FieldError({ msg }: { msg?: string }) {
  return msg ? <span className="mt-1 block text-xs text-danger">{msg}</span> : null;
}
