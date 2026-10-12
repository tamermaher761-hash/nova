"use server";
import { z } from "zod";
import { refresh } from "next/cache";
import { IANAZone } from "luxon";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { setTimezone, updatePreferences } from "@/server/services/preference.service";
import { isOffensiveName, OFFENSIVE_NAME_MESSAGE } from "@/lib/validation/assistant-name";
import { PreferencesSchema, preferencesFromFormData } from "@/lib/validation/preferences";
import { logError } from "@/server/admin/errors";

const TimezoneSchema = z.string().min(1).max(64).refine((tz) => IANAZone.isValidZone(tz), "Invalid timezone");

/** Saves the browser's IANA timezone right after sign-up. */
export async function saveTimezone(input: unknown): Promise<{ ok: boolean }> {
  const user = await requireUser(); // userId comes from the session, never from the client
  const parsed = TimezoneSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  await setTimezone(user.id, parsed.data);
  return { ok: true };
}

export type InstructionsState = { status: "idle" } | { status: "success" } | { status: "error"; message: string };

/** The user's own instructions for Oplex (≤ 800 chars). Empty = none. Stored as typed; they only ever affect THEIR chats. */
export async function saveCustomInstructions(_prev: InstructionsState, form: FormData): Promise<InstructionsState> {
  const user = await requireUser();
  const raw = String(form.get("customInstructions") ?? "").replace(/\r\n/g, "\n").trim();
  if (raw.length > 800) return { status: "error", message: "طويلة كثير (الحد 800 حرف)." };
  await db.userPreference.upsert({ where: { userId: user.id }, update: { customInstructions: raw || null }, create: { userId: user.id, customInstructions: raw || null } });
  return { status: "success" };
}

/** The name the user gives their AI (≤ 24 chars, no line breaks). Empty = Oplex. */
export async function saveAssistantName(_prev: InstructionsState, form: FormData): Promise<InstructionsState> {
  const user = await requireUser();
  const raw = String(form.get("assistantName") ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  if (raw.length > 24) return { status: "error", message: "طويل كثير (الحد 24 حرف)." };
  if (isOffensiveName(raw)) return { status: "error", message: OFFENSIVE_NAME_MESSAGE };
  await db.userPreference.upsert({ where: { userId: user.id }, update: { assistantName: raw || null }, create: { userId: user.id, assistantName: raw || null } });
  return { status: "success" };
}

export type SettingsState =
  | { status: "idle" }
  | { status: "success"; savedAt: number }
  | { status: "error"; message: string; fieldErrors?: Record<string, string> };

/** Settings form action (useActionState). Server-side validation is the source of truth. */
export async function saveSettings(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const user = await requireUser();
  const parsed = PreferencesSchema.safeParse(preferencesFromFormData(form));
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { status: "error", message: "في حقول غير صحيحة.", fieldErrors };
  }
  try {
    await updatePreferences(user.id, parsed.data);
  } catch (error) {
    logError({ source: "SERVER", message: `saving settings failed: ${error instanceof Error ? error.message : String(error)}`, error, path: "/settings" });
    return { status: "error", message: "ما قدرنا نحفظ الإعدادات. حاول مرة ثانية." };
  }
  refresh(); // re-render dashboard etc. with the new timezone
  return { status: "success", savedAt: Date.now() };
}
