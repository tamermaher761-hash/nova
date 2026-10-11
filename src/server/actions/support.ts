"use server";
import { refresh } from "next/cache";
import { requireUser } from "@/server/auth/session";
import { createTicket, SupportError, userClose, userReply } from "@/server/support/service";

export type SupportResult = { status: "idle" } | { status: "ok"; message: string; id?: string } | { status: "error"; message: string };

const say = (e: unknown): SupportResult => {
  if (e instanceof SupportError) {
    const m: Record<SupportError["code"], string> = {
      too_many: "كتبت كثير بوقت قصير. جرّب بعد شوي.",
      too_many_open: "عندك 5 تذاكر مفتوحة. سكّر واحدة أو استنى الرد.",
      invalid: "اكتب عنوان ورسالة أوضح شوي.",
      not_found: "ما لقيت هالتذكرة.",
      closed: "التذكرة مسكّرة.",
    };
    return { status: "error", message: m[e.code] };
  }
  return { status: "error", message: "صار خطأ. جرّب كمان مرة." };
};

export async function createTicketAction(_prev: SupportResult, form: FormData): Promise<SupportResult> {
  const user = await requireUser();
  try {
    const id = await createTicket(user.id, { subject: String(form.get("subject") ?? ""), category: String(form.get("category") ?? "other"), body: String(form.get("body") ?? "") });
    refresh();
    return { status: "ok", message: "وصلت رسالتك. بنرد عليك هون وبيجيك إشعار.", id };
  } catch (e) {
    return say(e);
  }
}

export async function replyTicketAction(id: string, text: string): Promise<SupportResult> {
  const user = await requireUser();
  try {
    await userReply(user.id, id, text);
    refresh();
    return { status: "ok", message: "انبعتت." };
  } catch (e) {
    return say(e);
  }
}

export async function closeTicketAction(id: string): Promise<SupportResult> {
  const user = await requireUser();
  try {
    await userClose(user.id, id);
    refresh();
    return { status: "ok", message: "تسكّرت التذكرة." };
  } catch (e) {
    return say(e);
  }
}
