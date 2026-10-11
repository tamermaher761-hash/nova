"use client";

import { useEffect, useState } from "react";
import { Share, X } from "lucide-react";
import { useT } from "@/lib/i18n/client";

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
const KEY = "nova:install-dismissed";

/** "Install Oplex" card: native prompt on Android/desktop Chrome, instructions on iPhone. Hidden once installed or dismissed. */
export function InstallPrompt() {
  const tx = useT();
  const [evt, setEvt] = useState<BIPEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(KEY) === "1";
    } catch {}
    if (standalone || dismissed) return;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvt(e as BIPEvent);
      setHidden(false);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    const t = setTimeout(() => {
      if (/iphone|ipad|ipod/i.test(navigator.userAgent)) {
        setIos(true);
        setHidden(false);
      }
    }, 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener("beforeinstallprompt", onPrompt);
    };
  }, []);

  if (hidden) return null;
  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(KEY, "1");
    } catch {}
  };

  return (
    <div className="nova-rise flex items-center gap-6 border-y border-line py-5">
      <div className="min-w-0 flex-1">
        <p className="text-[15px]">{tx("ثبّت Oplex على جهازك")}</p>
        <p className="mt-1 text-xs text-faint">
          {ios ? (
            <>
              {tx("من Safari:")} <Share className="inline size-3.5" strokeWidth={1.4} aria-label={tx("زر المشاركة")} /> {tx("← «إضافة إلى الشاشة الرئيسية»")}
            </>
          ) : (
            tx("بيفتح كتطبيق مستقل، وبتوصلك تذكيراته حتى لو مسكّر.")
          )}
        </p>
      </div>
      {evt && (
        <button
          type="button"
          onClick={async () => {
            await evt.prompt();
            await evt.userChoice;
            dismiss();
          }}
          className="shrink-0 rounded-full bg-accent px-5 py-2 text-sm text-accent-ink transition-opacity hover:opacity-90"
        >
          {tx("ثبّت")}
        </button>
      )}
      <button type="button" onClick={dismiss} aria-label={tx("إخفاء")} className="shrink-0 text-faint transition-colors hover:text-foreground">
        <X className="size-4" strokeWidth={1.4} aria-hidden />
      </button>
    </div>
  );
}
