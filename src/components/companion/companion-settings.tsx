"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { setActivityEnabledAction, clearLocationHistoryAction, resetStyleAction, setAutoMemoryAction, setLocationEnabledAction, setLocationHistoryAction } from "@/server/actions/companion";
import { LOCATION_FLAG } from "./location-sync";
import { Panel, SwitchRow as Switch } from "@/components/settings/ui";
import { ACTIVITY_FLAG, askMotionPermission, isNativeApp } from "./motion-tracker";
import { ActivityToday } from "./activity-today";
import { useT } from "@/lib/i18n/client";

/** Location, auto-memory and the learned writing style — all opt-in and reversible. */
export function CompanionSettings({ location, history, activity, places, place, autoMemory, style }: { location: boolean; history: boolean; activity: boolean; places: string[]; place: string | null; autoMemory: boolean; style: string | null }) {
  const t = useT();
  const [loc, setLoc] = useState(location);
  const [mem, setMem] = useState(autoMemory);
  const [hist, setHist] = useState(history);
  const [act, setAct] = useState(activity);
  const native = useSyncExternalStore(() => () => {}, isNativeApp, () => false); // inside the phone app (background tracking) or in a browser
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const toggleLocation = (v: boolean) => {
    setNote(null);
    if (!v) {
      setLoc(false);
      setHist(false);
      setAct(false);
      try {
        localStorage.removeItem(LOCATION_FLAG);
        localStorage.removeItem(ACTIVITY_FLAG);
      } catch {}
      return start(() => setLocationEnabledAction(false));
    }
    if (!("geolocation" in navigator)) return setNote(t("هالمتصفح ما بيدعم الموقع."));
    navigator.geolocation.getCurrentPosition(
      (p) =>
        start(async () => {
          await setLocationEnabledAction(true);
          try {
            localStorage.setItem(LOCATION_FLAG, "on");
          } catch {}
          setLoc(true);
          await fetch("/api/location", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ lat: +p.coords.latitude.toFixed(4), lon: +p.coords.longitude.toFixed(4) }),
          });
          setNote(t("تمام، صرت بعرف وين إنت تقريباً."));
        }),
      () => setNote(window.isSecureContext ? t("انرفض إذن الموقع. فعّله من إعدادات الموقع بالمتصفح.") : t("الموقع بيشتغل بس على https أو localhost.")),
      { timeout: 15_000 },
    );
  };

  return (
    <Panel className="divide-y divide-line overflow-hidden">
      <Switch
        on={loc}
        onChange={toggleLocation}
        disabled={pending}
        label={t("مشاركة موقعي")}
        hint={loc && place ? t("آخر مكان: {place}. بنحفظ آخر موقع بس، وبينمسح لما توقفه.", { place }) : t("للطقس والاقتراحات القريبة. بنحفظ آخر موقع بس، بدون سجل تنقلات.")}
      />
      {loc && (
        <div className="nova-fade divide-y divide-line">
          <Switch
            on={hist}
            onChange={(v) => {
              setHist(v);
              start(() => setLocationHistoryAction(v));
            }}
            disabled={pending}
            label={t("سجل الأماكن")}
            hint={t("Oplex بيتذكر وين رحت وإمتى (بس وإنت فاتح التطبيق)، عشان تسأله «وين رحت اليوم؟». بينمسح لحاله بعد 60 يوم.")}
          />
          {hist && (
            <div className="nova-fade flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm md:px-6">
              <span className="text-faint">{places.length ? t("أماكن محفوظة: {v1}", { v1: places.join("، ") }) : t("احكيله «هون بيتي» وهو بيحفظ المكان.")}</span>
              <button type="button" onClick={() => start(() => clearLocationHistoryAction())} className="text-xs text-faint transition-colors hover:text-danger">
                {t("امسح السجل")}
              </button>
            </div>
          )}
        </div>
      )}
      {loc && (
        <div className="nova-fade divide-y divide-line">
          <Switch
            on={act}
            onChange={(v) =>
              start(async () => {
                setNote(null);
                if (!v) {
                  try {
                    localStorage.removeItem(ACTIVITY_FLAG);
                  } catch {}
                  setAct(false);
                  await setActivityEnabledAction(false);
                  return;
                }
                const sensor = await askMotionPermission(); // iPhone asks here
                const res = await setActivityEnabledAction(true);
                if (!res.ok) return setNote(t("تتبّع الحركة والخطوات ميزة Pro. شوف الباقات من «الاشتراك» بالإعدادات."));
                try {
                  localStorage.setItem(ACTIVITY_FLAG, "on");
                } catch {}
                setAct(true);
                setNote(sensor ? (native ? t("تمام. صار بيعدّ خطواتك وبيتتبّع حركتك بالخلفية.") : t("تمام. افتح Oplex وإنت ماشي، وهو بيعدّ الخطوات وبيعرف إذا بالسيارة.")) : t("ما قدرت أوصل لحساس الحركة (أو انرفض). رح أقدّر الخطوات من المسافة اللي بتمشيها."));
              })
            }
            disabled={pending}
            label={t("تتبّع الحركة والخطوات")}
            hint={native ? t("بيعدّ خطواتك من عدّاد التلفون نفسه وبيعرف إذا ماشي أو راكض أو بالسيارة، وبيكمّل بالخلفية حتى والشاشة مطفية. بينمسح بعد 60 يوم.") : t("بيعدّ خطواتك وبيعرف إذا ماشي أو راكض أو بالسيارة. بالمتصفح بيشتغل بس وإنت فاتح Oplex والشاشة شغالة. للعدّ بالخلفية ثبّت تطبيق Oplex على التلفون. بينمسح بعد 60 يوم.")}
          />
          {act && <ActivityToday />}
        </div>
      )}
      <Switch
        on={mem}
        onChange={(v) => {
          setMem(v);
          start(() => setAutoMemoryAction(v));
        }}
        disabled={pending}
        label={t("ذاكرة تلقائية")}
        hint={t("Oplex بيحفظ لحاله الأشياء المهمة اللي بتحكيها (بدون كلمات سر أو أرقام حسابات أو أمور صحية). بتشوفها وتمسحها من صفحة الذاكرة.")}
      />
      <div className="nova-row px-5 py-5 md:px-6">
        <p className="text-[15px]">{t("أسلوبك بالكتابة")}</p>
        <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-faint">{style ?? t("لسا عم يتعلّم — بعد كم رسالة بيصير يحكي متلك.")}</p>
        {style && (
          <button type="button" onClick={() => start(() => resetStyleAction())} className="mt-3 text-xs text-faint transition-colors hover:text-foreground">
            {t("ابدأ من جديد")}
          </button>
        )}
      </div>
      {note && <p className="nova-rise px-5 py-4 text-sm text-muted md:px-6">{note}</p>}
    </Panel>
  );
}
