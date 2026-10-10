"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { useT } from "@/lib/i18n/client";

export function SignOutButton() {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = useState(false);

  return (
    <button
      type="button"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await authClient.signOut();
        router.replace("/sign-in");
        router.refresh();
      }}
      className="h-10 rounded-xl border border-line-strong px-4 text-sm transition hover:bg-raised disabled:opacity-60"
    >
      {pending ? "…" : t("تسجيل الخروج")}
    </button>
  );
}
