import { notFound } from "next/navigation";
import { requireUserContext } from "@/server/auth/context";
import { getConversation, getMainConversation, loadMessages } from "@/server/services/conversation.service";
import { NotFoundError } from "@/server/errors";
import { db } from "@/server/db/client";
import { Chat } from "./chat";
import { ChatLayout } from "./chat-layout";

/** Server part of the chat page: loads the conversation (owned), its messages and its pending actions. */
export async function ChatScreen({ prompt, conversationId }: { prompt?: Promise<string | undefined>; conversationId?: Promise<string> }) {
  const ctx = await requireUserContext();
  const initialPrompt = await prompt;
  const loadedAt = new Date().toISOString();
  let conversation;
  try {
    const id = conversationId ? await conversationId : undefined;
    conversation = id ? await getConversation(ctx.userId, id) : await getMainConversation(ctx.userId);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const [messages, pending] = await Promise.all([
    loadMessages(ctx.userId, conversation.id, 60),
    db.pendingAction.findMany({
      where: { userId: ctx.userId, conversationId: conversation.id },
      select: { id: true, status: true, expiresAt: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);
  const now = new Date();
  const decisions = Object.fromEntries(pending.map((p) => [p.id, p.status === "AWAITING_CONFIRMATION" && p.expiresAt < now ? "EXPIRED" : p.status]));

  return (
    <ChatLayout hasMessages={messages.length > 0} conversationId={conversation.id}>
      <Chat key={conversation.id} conversationId={conversation.id} initialMessages={messages} incognito={conversation.incognito} decisions={decisions} loadedAt={loadedAt} initialPrompt={initialPrompt} userName={ctx.name.split(" ")[0]} />
    </ChatLayout>
  );
}
