"use client";

import { NotificationBell } from "@/components/notifications/bell";
import { CreditsPill } from "@/components/billing/credits-pill";
import { ProfileMenu } from "./profile-menu";
import { LanguageSwitch } from "./language-switch";

/** Notifications and the profile menu — the same two controls at the end of every header in the app. */
export function HeaderCluster() {
  return (
    <div className="flex items-center gap-1 rounded-full border border-line bg-surface/50 p-1" dir="ltr">
      <LanguageSwitch className="border-transparent" />
      <CreditsPill />
      <NotificationBell />
      <ProfileMenu />
    </div>
  );
}
