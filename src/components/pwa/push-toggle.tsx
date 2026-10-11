"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useT } from "@/lib/i18n/client";

type State = "loading" | "unsupported" | "insecure" | "ios-install" | "not-configured" | "denied" | "off" | "on";

const b64ToBytes = (b64: string) => {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

async function detect(): Promise<State> {
  if (!window.isSecureContext) return "insecure";
  if (isIos() && !isStandalone()) return "ios-install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const res = await fetch("/api/push/subscribe", { cache: "no-store" });
  if (res.status === 503) return "not-configured";
  const reg = await navigator.serviceWorker.register("/sw.js");
  return (await reg.pushManager.getSubscription()) ? "on" : "off";
}

/** Phone/desktop push: subscribe this device, send a test, or turn it off. */
export function PushToggle() {
  const t = useT();
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    detect()
      .then((s) => alive && setState(s))
      .catch(() => alive && setState("unsupported"));
    return () => {
      alive = false;
    };
  }, []);

  const enable = async () => {
    setBusy(true);
    setNote(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
      const { publicKey } = (await (await fetch("/api/push/subscribe")).json()) as { publicKey: string };
      const reg = await navigator.serviceWorker.ready;
      // The browser talks to its push service (Google/Apple/Mozilla) here; don't spin forever if it can't.
      const sub = await Promise.race([
        reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 20_000)),
      ]);
      const res = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
      if (!res.ok) throw new Error(String(res.status));
      setState("on");
      await test();
    } catch (e) {
      console.error(e);
      setNote(e instanceof Error && e.message === "timeout" ? t("المتصفح ما قدر يوصل لخدمة الإشعارات. تأكد من النت وجرّب كمان مرة.") : t("ما زبط التفعيل. جرّب كمان مرة."));
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await fetch("/api/push/subscribe", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe();
    }
    setState("off");
    setBusy(false);
  };

  const test = async () => {
    const r = (await (await fetch("/api/push/test", { method: "POST" })).json().catch(() => ({}))) as { sent?: number };
    setNote(r.sent ? t("انبعت إشعار تجربة 🔔") : t("ما وصل الإشعار — جرّب تفعّله من جديد."));
  };

  const msg: Partial<Record<State, string>> = {
    unsupported: t("هالمتصفح ما بيدعم إشعارات Push."),
    insecure: t("الإشعارات على التلفون بدها رابط https. افتح Oplex من localhost على الكمبيوتر، أو من رابط https (نفق أو بعد النشر)."),
    "ios-install": t("على الآيفون: افتح Oplex بـ Safari ← زر المشاركة ← «إضافة إلى الشاشة الرئيسية»، وبعدها فعّل الإشعارات من جوا التطبيق."),
    "not-configured": t("مفاتيح الإشعارات مش مضبوطة بالسيرفر. شغّل مرة وحدة: npm run push:keys وأعد تشغيل السيرفر."),
    denied: t("الإشعارات مرفوضة لهالموقع. فعّلها من إعدادات الموقع بالمتصفح (أيقونة القفل)."),
  };

  return (
    <div className="flex flex-col gap-3">
      {state === "loading" && <Loader2 className="size-5 animate-spin text-muted" aria-label={t("عم يحمّل")} />}
      {msg[state] && <p className="text-sm text-muted">{msg[state]}</p>}
      {state === "off" && (
        <button
          type="button"
          onClick={enable}
          disabled={busy}
          className="flex h-10 w-fit items-center gap-2 rounded-full bg-accent px-5 text-sm text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden />} {t("فعّل الإشعارات على هالجهاز")}
        </button>
      )}
      {state === "on" && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="me-2 flex items-center gap-2 text-sm">
            <span className="size-1.5 rounded-full bg-accent" /> {t("مفعّلة على هالجهاز")}
          </span>
          <button type="button" onClick={test} className="flex h-9 items-center gap-1.5 rounded-full border border-line-strong px-4 text-sm text-muted transition-colors hover:text-foreground">
            {t("جرّب")}
          </button>
          <button type="button" onClick={disable} disabled={busy} className="h-9 px-3 text-sm text-faint transition-colors hover:text-foreground">
            {t("أوقفها")}
          </button>
        </div>
      )}
      {note && <p className="nova-rise text-sm">{note}</p>}
    </div>
  );
}
