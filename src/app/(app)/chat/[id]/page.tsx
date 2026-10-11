import type { Metadata } from "next";
import { Suspense } from "react";
import { ChatScreen } from "@/components/chat/chat-screen";

export const metadata: Metadata = { title: { absolute: "Oplex" } };

/** /chat/:id → that conversation (404 if it isn't the signed-in user's). */
export default function ChatByIdPage({ params }: PageProps<"/chat/[id]">) {
  return (
    <Suspense fallback={<div className="flex-1" />}>
      <ChatScreen conversationId={params.then((p) => p.id)} />
    </Suspense>
  );
}
