import type { Metadata } from "next";
import { Suspense } from "react";
import { ChatScreen } from "@/components/chat/chat-screen";

export const metadata: Metadata = { title: { absolute: "Oplex" } };

/** /chat → the most recently active conversation. */
export default function ChatPage({ searchParams }: PageProps<"/chat">) {
  return (
    <Suspense fallback={<div className="flex-1" />}>
      <ChatScreen prompt={searchParams.then((sp) => (typeof sp.q === "string" ? sp.q.slice(0, 2000) : undefined))} />
    </Suspense>
  );
}
