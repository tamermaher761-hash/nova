import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Bell, Brain, Download, Gauge, KeyRound, ShieldCheck, Sparkles, UserRound, Zap } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { getPreferences } from "@/server/services/preference.service";
import { minutesToHhmm } from "@/lib/validation/preferences";
import { SettingsForm } from "@/components/settings/settings-form";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { PushToggle } from "@/components/pwa/push-toggle";
import { InstallPrompt } from "@/components/pwa/install-prompt";
import { CompanionSettings } from "@/components/companion/companion-settings";
import { CustomInstructions } from "@/components/settings/custom-instructions";
import { AssistantName } from "@/components/settings/assistant-name";
import { BillingPanel } from "@/components/billing/billing-panel";
import { ProfileHero } from "@/components/settings/profile-hero";
import { SettingsNav, type NavSection } from "@/components/settings/settings-nav";
import { SettingsSection } from "@/components/settings/section";
import { Block, Panel } from "@/components/settings/ui";
import { listPlaces } from "@/server/companion/location";
import { getT } from "@/lib/i18n/server";
import { Arrow } from "@/components/shell/arrow";
import { OplexCredit } from "@/components/brand/oplex";
import { SecuritySettings } from "@/components/settings/security-settings";
import { db } from "@/server/db/client";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("الإعدادات") };
}

const SECTIONS: NavSection[] = [
  { id: "assistant", label: "مساعدك", icon: <Sparkles strokeWidth={1.5} /> },
  { id: "plan", label: "الاشتراك والرصيد", icon: <Zap strokeWidth={1.5} /> },
  { id: "privacy", label: "الخصوصية والتعلّم", icon: <ShieldCheck strokeWidth={1.5} /> },
  { id: "alerts", label: "الإشعارات والوقت", icon: <Bell strokeWidth={1.5} /> },
  { id: "security", label: "الأمان", icon: <KeyRound strokeWidth={1.5} /> },
  { id: "account", label: "بياناتي وحسابي", icon: <UserRound strokeWidth={1.5} /> },
];

export default function SettingsPage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-6 pb-28 pt-16 md:px-10 md:pt-20">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-3xl bg-surface/60" />}>
        <SettingsContent />
      </Suspense>
    </main>
  );
}

/** A link that is a whole row: label, hint, and an arrow that leans toward where it goes. */
function LinkRow({ href, icon: Icon, title, hint, download }: { href: string; icon: typeof Brain; title: string; hint: string; download?: boolean }) {
  const inner = (
    <>
      <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line text-muted transition-colors duration-300 group-hover:border-accent/40 group-hover:text-accent">
        <Icon className="size-[17px]" strokeWidth={1.5} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px]">{title}</span>
        <span className="mt-0.5 block text-[13px] font-light text-faint">{hint}</span>
      </span>
      <Arrow className="text-faint group-hover:text-accent" />
    </>
  );
  const cls = "nova-row group flex items-center gap-4 px-5 py-4 md:px-6";
  return download ? (
    <a href={href} download className={cls}>
      {inner}
    </a>
  ) : (
    <Link href={href} className={cls}>
      {inner}
    </Link>
  );
}

async function SettingsContent() {
  const t = await getT();
  const user = await requireUser();
  const p = await getPreferences(user.id);
  const places = (await listPlaces(user.id)).map((x) => x.name);
  const secure = await db.user.findUnique({ where: { id: user.id }, select: { twoFactorEnabled: true } });

  return (
    <>
      <ProfileHero name={user.name} email={user.email} assistant={p.assistantName?.trim() || "Oplex"} timezone={p.timezone} location={p.locationEnabled} tracking={p.activityEnabled} />

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_13rem] lg:gap-16">
        <div className="flex min-w-0 flex-col gap-16">
          <SettingsSection id="assistant" n={1} icon={<Sparkles strokeWidth={1.5} aria-hidden />} title={t("مساعدك")} hint={t("اسمه، وكيف بدك ياه يحكي معك.")}>
            <div className="flex flex-col gap-4">
              <AssistantName initial={p.assistantName ?? ""} />
              <CustomInstructions initial={p.customInstructions ?? ""} />
            </div>
          </SettingsSection>

          <SettingsSection id="plan" n={2} icon={<Zap strokeWidth={1.5} aria-hidden />} title={t("الاشتراك والرصيد")} hint={t("باقتك، كم باقي، وطلبات الدفع.")}>
            <BillingPanel />
          </SettingsSection>

          <SettingsSection id="privacy" n={3} icon={<ShieldCheck strokeWidth={1.5} aria-hidden />} title={t("الخصوصية والتعلّم")} hint={t("شو بيشوف وشو بيتذكّر. كل شي اختياري وبترجع عنه بأي وقت.")}>
            <CompanionSettings location={p.locationEnabled} history={p.locationHistory} activity={p.activityEnabled} places={places} place={p.lastPlace} autoMemory={p.autoMemory} style={p.styleProfile} />
          </SettingsSection>

          <SettingsSection id="alerts" n={4} icon={<Bell strokeWidth={1.5} aria-hidden />} title={t("الإشعارات والوقت")} hint={t("إمتى بيكلمك، وبأي منطقة زمنية، وإمتى بيستأذنك.")}>
            <div className="flex flex-col gap-4">
              <InstallPrompt />
              <Panel>
                <Block title={t("إشعارات على هالجهاز")} hint={t("التذكيرات والمتابعات بتوصلك حتى لو التطبيق مسكّر.")}>
                  <PushToggle />
                </Block>
              </Panel>
              <SettingsForm
                initial={{
                  timezone: p.timezone,
                  quietHoursEnabled: p.quietHoursEnabled,
                  quietHoursStart: minutesToHhmm(p.quietHoursStartMinute),
                  quietHoursEnd: minutesToHhmm(p.quietHoursEndMinute),
                  dailyBriefingEnabled: p.dailyBriefingEnabled,
                  dailyBriefingTime: minutesToHhmm(p.dailyBriefingMinute),
                  maxProactivePerDay: p.maxProactivePerDay,
                  confirmationMode: p.confirmationMode,
                }}
              />
            </div>
          </SettingsSection>

          <SettingsSection id="security" n={5} icon={<KeyRound strokeWidth={1.5} aria-hidden />} title={t("الأمان")} hint={t("كلمة المرور والتحقق بخطوتين.")}>
            <SecuritySettings twoFactorEnabled={Boolean(secure?.twoFactorEnabled)} />
          </SettingsSection>

          <SettingsSection id="account" n={6} icon={<UserRound strokeWidth={1.5} aria-hidden />} title={t("بياناتي وحسابي")} hint={t("شوف بياناتك، نزّلها، أو سجّل خروج.")}>
            <div className="flex flex-col gap-4">
              <Panel className="divide-y divide-line overflow-hidden">
                <LinkRow href="/memory" icon={Brain} title={t("الذاكرة")} hint={t("شو بيعرف Oplex عنك. عدّل أو احذف.")} />
                <LinkRow href="/usage" icon={Gauge} title={t("الاستهلاك")} hint={t("كم توكن بتاكل كل رسالة.")} />
                <LinkRow href="/api/calendar/export" icon={Download} title={t("تصدير التقويم")} hint={t("نزّل مواعيدك كملف .ics للموبايل.")} download />
              </Panel>
              <Panel>
                <Block title={t("الحساب")} hint={user.email}>
                  <SignOutButton />
                </Block>
              </Panel>
            </div>
          </SettingsSection>
        </div>

        <div className="order-first min-w-0 lg:order-none">
          <SettingsNav sections={SECTIONS.map((s) => ({ ...s, label: t(s.label) }))} />
        </div>
      </div>
      <p className="mt-16 text-center">
        <OplexCredit />
      </p>
    </>
  );
}
