"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useMenu } from "@/lib/menu";
import { LogOut, Settings, ShieldCheck, Zap } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { useT } from "@/lib/i18n/client";

type Me = { name: string; email: string; isAdmin?: boolean };
let cached: Me | null = null;

/** Things remembered on this device for the signed-in person (tracking switches, the AI's name) — gone when they sign out. */
const DEVICE_KEYS = ["nova:location", "nova:activity", "nova:assistant-name", "nova:native-seen"];

/** The profile in the top-left corner: an avatar; click → a small menu with settings and sign out. */
export function ProfileMenu() {
  const t = useT();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(cached);
  const { ref, menu } = useMenu();
  const [leaving, setLeaving] = useState(false);
  const [pos, setPos] = useState({ top: 56, left: 8 });

  useEffect(() => {
    if (cached) return;
    void fetch("/api/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: Me | null) => {
        if (j) setMe((cached = j));
      })
      .catch(() => undefined);
  }, []);

  const toggle = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) {
      const w = 232;
      setPos({ top: r.bottom + 8, left: Math.min(Math.max(8, r.left), window.innerWidth - w - 8) });
    }
    menu.toggle();
  };

  const signOut = async () => {
    setLeaving(true);
    for (const k of DEVICE_KEYS) {
      try {
        localStorage.removeItem(k);
      } catch {}
    }
    cached = null;
    await authClient.signOut();
    router.replace("/sign-in");
    router.refresh();
  };

  const initial = (me?.name || me?.email || t("؟")).trim().charAt(0).toUpperCase();
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-label={t("الحساب")}
        aria-haspopup="menu"
        aria-expanded={menu.isOpen}
        title={me?.name || t("الحساب")}
        className={`grid size-10 place-items-center rounded-full border md:size-8 text-[13px] font-medium transition-colors duration-200 ${menu.isOpen ? "border-accent/60 text-accent shadow-[0_0_0_4px_rgb(91_124_255/0.08)]" : "border-line-strong text-muted hover:border-accent/40 hover:text-foreground"}`}
      >
        {initial}
      </button>
      {menu.mounted && (
        <div role="menu" style={{ top: pos.top, left: pos.left }} className={`${menu.closing ? "nova-menu-out" : "nova-menu-in"} fixed z-50 w-[232px] overflow-hidden rounded-xl border border-line bg-surface shadow-lg`}>
          <div className="border-b border-line px-4 py-3.5">
            <p className="truncate text-[14px]">{me?.name || "…"}</p>
            <p dir="ltr" className="mt-0.5 truncate text-start text-[12px] font-light text-faint">
              {me?.email}
            </p>
          </div>
          <Link href="/settings" role="menuitem" onClick={() => menu.close()} className="flex h-11 items-center gap-3 px-4 text-[14px] font-light text-muted transition-colors hover:bg-foreground/[0.04] hover:text-foreground">
            <Settings className="size-[16px]" strokeWidth={1.5} aria-hidden />
            {t("الإعدادات")}
          </Link>
          <Link href="/pricing" role="menuitem" onClick={() => menu.close()} className="flex h-11 items-center gap-3 border-t border-line px-4 text-[14px] font-light text-muted transition-colors hover:bg-foreground/[0.04] hover:text-foreground">
            <Zap className="size-[16px]" strokeWidth={1.5} aria-hidden />
            {t("الاشتراك والرصيد")}
          </Link>
          {me?.isAdmin && (
            <Link href="/admin" role="menuitem" onClick={() => menu.close()} className="flex h-11 items-center gap-3 border-t border-line px-4 text-[14px] font-light text-muted transition-colors hover:bg-foreground/[0.04] hover:text-foreground">
              <ShieldCheck className="size-[16px]" strokeWidth={1.5} aria-hidden />
              {t("الإدارة")}
            </Link>
          )}
          <button type="button" role="menuitem" disabled={leaving} onClick={() => void signOut()} className="flex h-11 w-full items-center gap-3 border-t border-line px-4 text-start text-[14px] font-light text-muted transition-colors hover:bg-foreground/[0.04] hover:text-danger disabled:opacity-60">
            <LogOut className="size-[16px]" strokeWidth={1.5} aria-hidden />
            {leaving ? t("عم أطلّعك…") : t("تسجيل الخروج")}
          </button>
        </div>
      )}
    </div>
  );
}
