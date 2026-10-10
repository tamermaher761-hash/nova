"use server";
import { generateId, type UIMessage } from "ai";
import { requireUserContext } from "@/server/auth/context";
import { decidePendingAction } from "@/server/ai/actions";
import { redirect } from "next/navigation";
import { archiveConversation, saveMessages } from "@/server/services/conversation.service";
import { NotFoundError } from "@/server/errors";

/**
 * The ONLY way a pending (risky) AI action gets executed: the user clicks
 * Confirm/Cancel in the chat. Returns the assistant line to append.
 */
export async function decideAction(id: string, approve: boolean): Promise<{ status: string; message: UIMessage | null }> {
  const ctx = await requireUserContext();
  try {
    const r = await decidePendingAction(ctx, id, approve);
    if (!r.text || !r.conversationId) return { status: r.status, message: null };
    const message: UIMessage = { id: generateId(), role: "assistant", parts: [{ type: "text", text: r.text }] };
    await saveMessages(ctx.userId, r.conversationId, [message]);
    return { status: r.status, message };
  } catch (e) {
    if (e instanceof NotFoundError) return { status: "NOT_FOUND", message: null };
    throw e;
  }
}

/** "امسح المحادثة" — THIS chat is archived (hidden from the list); you land on your latest other chat, or a fresh one. */
export async function deleteChatAction(conversationId: string) {
  const ctx = await requireUserContext();
  try {
    await archiveConversation(ctx.userId, conversationId);
  } catch (e) {
    if (!(e instanceof NotFoundError)) throw e;
  }
  redirect("/chat");
}
