"use client";

import { useActionState } from "react";
import { saveSettingsAction, type AdminResult } from "@/server/actions/admin";
import type { RuntimeSettings } from "@/server/admin/settings";
import { MAINTENANCE_PAGES } from "@/lib/maintenance-pages";

const field = "h-11 w-full min-w-0 rounded-xl border border-line bg-background/40 px-3.5 text-[14px] font-light tabular-nums outline-none transition-[border-color,box-shadow] focus:border-accent/50 focus:shadow-[0_0_0_4px_rgb(91_124_255/0.08)]";

function Num({ name, label, hint, value, defaultValue }: { name: string; label: string; hint: string; value: number; defaultValue: number }) {
  return (
    <label className="flex flex-col gap-1.5 text-[13px] font-light text-muted">
      {label}
      <input name={name} type="number" min={0} defaultValue={value} placeholder={String(defaultValue)} className={field} />
      <span className="text-[11.5px] text-faint">{hint} · الأساسي {defaultValue}</span>
    </label>
  );
}

/** The knobs: limits, the guest allowance, a maintenance switch and an announcement. Saved values apply on the next message. */
export function SettingsForm({ values, defaults }: { values: RuntimeSettings; defaults: RuntimeSettings }) {
  const [state, action, pending] = useActionState<AdminResult, FormData>(saveSettingsAction, { status: "idle" });
  return (
    <form action={action} className="space-y-10">
      <section>
        <h2 className="mb-1 text-xl font-light">الحدود</h2>
        <p className="mb-5 text-[13.5px] font-light text-muted">الرصيد ≈ رسالة. التغيير بيمشي على الكل فوراً.</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Num name="freeDailyCredits" label="رصيد المجاني كل 4 ساعات" hint="لكل حساب مجاني" value={values.freeDailyCredits} defaultValue={defaults.freeDailyCredits} />
          <Num name="proDailyCredits" label="رصيد Pro كل 4 ساعات" hint="لكل مشترك" value={values.proDailyCredits} defaultValue={defaults.proDailyCredits} />
          <Num name="guestMessages" label="رسائل الضيف" hint="قبل ما يسجّل دخول" value={values.guestMessages} defaultValue={defaults.guestMessages} />
          <Num name="freeMaxPhotos" label="صور المجاني بالرسالة" hint="أقصى 20" value={values.freeMaxPhotos} defaultValue={defaults.freeMaxPhotos} />
          <Num name="proMaxPhotos" label="صور Pro بالرسالة" hint="أقصى 20" value={values.proMaxPhotos} defaultValue={defaults.proMaxPhotos} />
        </div>
      </section>

      <section>
        <h2 className="mb-1 text-xl font-light">إعلان للكل</h2>
        <p className="mb-5 text-[13.5px] font-light text-muted">سطر بيطلع بأعلى التطبيق لكل المستخدمين. فاضي = بدون إعلان.</p>
        <input name="announcement" defaultValue={values.announcement} maxLength={200} placeholder="مثلاً: بكرة الساعة 10 مساءً في تحديث قصير." className={field} />
      </section>

      <section>
        <h2 className="mb-1 text-xl font-light">وضع الصيانة</h2>
        <p className="mb-5 text-[13.5px] font-light text-muted">بيوقف الشات للكل (وللضيوف) وبيظهر لهم قفل فيه رسالتك وعدّاد. إنت كأدمن بتضل تقدر تحكي وتفتح اللوحة.</p>
        <label className="mb-4 flex cursor-pointer items-center gap-3 text-[14px] font-light">
          <input type="checkbox" name="maintenance" defaultChecked={values.maintenance} className="size-4 accent-[#5b7cff]" />
          فعّل وضع الصيانة
        </label>
        <input name="maintenanceMessage" defaultValue={values.maintenanceMessage} maxLength={200} className={field} />
        <input type="hidden" name="maintenanceUntil" value={values.maintenanceUntil} />
        <label className="mt-4 flex max-w-xs flex-col gap-1.5 text-[13px] font-light text-muted">
          المدة المتوقعة (دقائق)
          <input name="maintenanceMinutes" type="number" min={0} placeholder={values.maintenanceUntil ? "اتركه فاضي لتبقي الوقت الحالي" : "مثلاً 30"} className={field} />
          <span className="text-[11.5px] text-faint">بيظهر للناس عدّاد تنازلي. {values.maintenance && values.maintenanceUntil ? `الحالي: ${new Date(values.maintenanceUntil).toLocaleString("ar-u-nu-latn", { dateStyle: "short", timeStyle: "short" })}` : ""}</span>
        </label>
      </section>

      <section>
        <h2 className="mb-1 text-xl font-light">صفحات بالصيانة</h2>
        <p className="mb-5 text-[13.5px] font-light text-muted">اختار الصفحات اللي بدك تسكّرها لحالها والباقي بيضل شغّال. الناس بيشوفوا شاشة صيانة مكانها، وإنت كأدمن بتضل تفتحها. بتتسكّر وبتنفتح خلال دقيقة بدون ما حدا يعمل تحديث.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MAINTENANCE_PAGES.map((p) => (
            <label key={p.key} className="flex cursor-pointer items-center gap-3 rounded-xl border border-line px-4 py-3 text-[14px] font-light transition-colors has-[:checked]:border-accent/50 has-[:checked]:bg-accent/[0.07]">
              <input type="checkbox" name="pagesDown" value={p.key} defaultChecked={values.pagesDown.includes(p.key)} className="size-4 accent-[#5b7cff]" />
              {p.label}
              <span dir="ltr" className="ms-auto text-[11.5px] text-faint">{p.href}</span>
            </label>
          ))}
        </div>
        <input name="pagesMessage" defaultValue={values.pagesMessage} maxLength={200} aria-label="رسالة الصفحات المسكّرة" className={`${field} mt-4`} />
        <p className="mt-2 text-[11.5px] text-faint">هاي الرسالة بتظهر على كل صفحة مسكّرة. ملاحظة: بتسكّر الصفحة قدام الناس، وما بتوقف الخدمات اللي وراها (الشات الكامل بوضع الصيانة فوق).</p>
      </section>

      <section>
        <h2 className="mb-1 text-xl font-light">الروابط</h2>
        <p className="mb-5 text-[13.5px] font-light text-muted">لما حدا يبعت رابط، Oplex بيفتحه وبيفحصه (وين بيودّي فعلاً، علامات الاحتيال) وبيقرأ محتواه. بتقدر توقفه إذا بدك.</p>
        <label className="flex cursor-pointer items-center gap-3 text-[14px] font-light">
          <input type="checkbox" name="linkCheck" defaultChecked={values.linkCheck} className="size-4 accent-[#5b7cff]" />
          خلّي Oplex يفتح الروابط ويفحصها
        </label>
      </section>

      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" disabled={pending} className="nova-cta h-11 px-8 text-[14px] disabled:opacity-60">
          {pending ? "…" : "احفظ"}
        </button>
        {state.status !== "idle" && (
          <p role="status" className={`text-sm ${state.status === "ok" ? "text-accent" : "text-danger"}`}>
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}
