import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { GuestChat } from "@/components/guest/guest-chat";
import { SiteHeader } from "@/components/site/site-header";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: { absolute: t("Oplex — مساعدك الشخصي") } };
}

// A chat creates random ids as it renders, so it is rendered per request (not frozen into the build).
async function Chat() {
  await connection();
  return <GuestChat />;
}

/**
 * The front door is a chat, like any good assistant: you can talk to it right away (a plain AI, a few free messages). Calendar,
 * tasks, reminders, memory and saved chats unlock with an account. Signed-in visitors are sent to /chat by the proxy.
 */
export default function Home() {
  return (
    <div className="flex h-dvh flex-col">
      <SiteHeader />
      <Suspense fallback={<div className="nova-ambient flex-1" />}>
        <Chat />
      </Suspense>
    </div>
  );
}
