"use client";

import { useState, useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n/client";

const noop = () => () => {};
const read = () => ("Notification" in window ? Notification.permission : "unsupported");

/** Lets the user allow browser notifications (shown while Oplex is open in a tab). */
export function BrowserNotificationsToggle() {
  const t = useT();
  const initial = useSyncExternalStore(noop, read, () => "default");
  const [perm, setPerm] = useState<string | null>(null);
  const state = perm ?? initial;

  if (state === "unsupported") return <p className="text-sm text-muted">{t("المتصفح ما بيدعم الإشعارات.")}</p>;
  if (state === "granted") return <p className="text-sm text-foreground">{t("✓ مفعّلة على هالجهاز")}</p>;
  if (state === "denied")
    return <p className="text-sm text-muted">{t("انرفضت من المتصفح. فعّلها من إعدادات الموقع (أيقونة القفل جنب الرابط).")}</p>;
  return (
    <button
      type="button"
      onClick={async () => setPerm(await Notification.requestPermission())}
      className="h-11 rounded-xl border border-line-strong px-4 text-sm hover:bg-raised"
    >
      {t("فعّل إشعارات المتصفح")}
    </button>
  );
}
