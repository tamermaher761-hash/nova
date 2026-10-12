"use server";
import { refresh } from "next/cache";
import { requireUser } from "@/server/auth/session";
import { isAdminEmail } from "@/server/billing/plans";
import { addCredits, decidePaymentRequest, grantPro } from "@/server/billing/credits";
import { findUserByEmail } from "@/server/billing/admin";
import { db } from "@/server/db/client";
import { MAINTENANCE_PAGE_KEYS } from "@/lib/maintenance-pages";
import { clearErrors, deleteError, resolveError } from "@/server/admin/errors";
import { audit, saveSettings, SETTING_DEFAULTS, type RuntimeSettings } from "@/server/admin/settings";
import net from "node:net";
import { dropBlockedCache } from "@/server/security/shield";
import { isUnblockable } from "@/server/security/ip";
import { adminClose, adminReply } from "@/server/support/service";
import { windowOf } from "@/server/billing/credits";

async function requireAdmin() {
  const user = await requireUser();
  if (!isAdminEmail(user.email)) throw new Error("FORBIDDEN");
  return user;
}

export type AdminResult = { status: "idle" } | { status: "ok"; message: string } | { status: "error"; message: string };
const ok = (message: string): AdminResult => ({ status: "ok", message });
const fail = (message: string): AdminResult => ({ status: "error", message });

/** The error log: mark a problem solved (it reopens by itself if it happens again), delete it, or clear the list. */
export async function resolveErrorAction(id: string, resolved: boolean) {
  await requireAdmin();
  await resolveError(id, resolved);
  refresh();
}
export async function deleteErrorAction(id: string) {
  await requireAdmin();
  await deleteError(id);
  refresh();
}
export async function clearErrorsAction(mode: "resolved" | "all") {
  const admin = await requireAdmin();
  const r = await clearErrors(mode);
  await audit(admin.email, "errors.clear", mode, String(r.count));
  refresh();
}

/** Approve or reject a «I paid» request (the owner checked the transfer first). */
export async function decideRequestAction(id: string, approve: boolean) {
  const admin = await requireAdmin();
  const r = await decidePaymentRequest(id, approve, admin.email);
  if (r.ok) await audit(admin.email, approve ? "request.approve" : "request.reject", id);
  refresh();
}

/** A gift or a manual fix: Pro days and/or credits for a person, by email. `paid` records real money received (default 0 = a gift). */
export async function grantAction(_prev: AdminResult, form: FormData): Promise<AdminResult> {
  const admin = await requireAdmin();
  const email = String(form.get("email") ?? "");
  const days = Math.max(0, Math.min(366, Math.floor(Number(form.get("days") ?? 0)) || 0));
  const credits = Math.max(0, Math.min(100_000, Math.floor(Number(form.get("credits") ?? 0)) || 0));
  const paid = Math.max(0, Number(form.get("paid") ?? 0) || 0);
  if (!email || (!days && !credits)) return fail("اكتب الإيميل ودخّل أيام أو رصيد.");
  const user = await findUserByEmail(email);
  if (!user) return fail("ما في مستخدم بهالإيميل.");
  if (days) await grantPro(user.id, days, { source: "admin_grant", amountUsd: paid });
  if (credits) await addCredits(user.id, credits, { source: "admin_grant", amountUsd: days ? 0 : paid });
  await audit(admin.email, "grant", user.email, `${days ? `+${days}d ` : ""}${credits ? `+${credits}cr ` : ""}${paid ? `$${paid}` : "gift"}`);
  refresh();
  return ok(`تمام: ${user.email} ${days ? `+${days} يوم Pro ` : ""}${credits ? `+${credits} رصيد` : ""}`);
}

/** The person must exist, and an admin can't be turned off or deleted from here (so nobody locks themselves out). */
async function target(userId: string) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, email: true } });
  if (!user) return { error: fail("المستخدم مش موجود.") } as const;
  return { user } as const;
}
const protectedAccount = (email: string) => isAdminEmail(email);

export async function suspendUserAction(userId: string, reason: string): Promise<AdminResult> {
  const admin = await requireAdmin();
  const t = await target(userId);
  if (!t.user) return t.error ?? fail("المستخدم مش موجود.");
  if (protectedAccount(t.user.email)) return fail("ما بتقدر توقف حساب أدمن.");
  await db.$transaction([
    db.user.update({ where: { id: userId }, data: { suspendedAt: new Date(), suspendedReason: reason.trim().slice(0, 200) || null } }),
    db.session.deleteMany({ where: { userId } }), // signed out everywhere, right now
  ]);
  await audit(admin.email, "user.suspend", t.user.email, reason);
  refresh();
  return ok("انوقف الحساب وانسجّل خروجه من كل الأجهزة.");
}

export async function unsuspendUserAction(userId: string): Promise<AdminResult> {
  const admin = await requireAdmin();
  const t = await target(userId);
  if (!t.user) return t.error ?? fail("المستخدم مش موجود.");
  await db.user.update({ where: { id: userId }, data: { suspendedAt: null, suspendedReason: null } });
  await audit(admin.email, "user.unsuspend", t.user.email);
  refresh();
  return ok("رجع الحساب شغّال.");
}

export async function revokeSessionsAction(userId: string): Promise<AdminResult> {
  const admin = await requireAdmin();
  const t = await target(userId);
  if (!t.user) return t.error ?? fail("المستخدم مش موجود.");
  const r = await db.session.deleteMany({ where: { userId } });
  await audit(admin.email, "user.signout_all", t.user.email, `${r.count} sessions`);
  refresh();
  return ok(`انسجّل خروجه من ${r.count} جهاز.`);
}

export async function removeProAction(userId: string): Promise<AdminResult> {
  const admin = await requireAdmin();
  const t = await target(userId);
  if (!t.user) return t.error ?? fail("المستخدم مش موجود.");
  await db.billing.upsert({ where: { userId }, update: { proUntil: null }, create: { userId } });
  await audit(admin.email, "user.remove_pro", t.user.email);
  refresh();
  return ok("انلغى Pro.");
}

export async function setCreditsAction(userId: string, credits: number): Promise<AdminResult> {
  const admin = await requireAdmin();
  const t = await target(userId);
  if (!t.user) return t.error ?? fail("المستخدم مش موجود.");
  const n = Math.max(0, Math.min(1_000_000, Math.floor(Number(credits)) || 0));
  await db.billing.upsert({ where: { userId }, update: { packCredits: n }, create: { userId, packCredits: n } });
  await audit(admin.email, "user.set_credits", t.user.email, String(n));
  refresh();
  return ok(`الرصيد المشترى صار ${n}.`);
}

/** Give this window's allowance back (e.g. after an outage on our side). */
export async function resetTodayAction(userId: string): Promise<AdminResult> {
  const admin = await requireAdmin();
  const t = await target(userId);
  if (!t.user) return t.error ?? fail("المستخدم مش موجود.");
  const prefs = await db.userPreference.findUnique({ where: { userId }, select: { timezone: true } });
  const day = windowOf(prefs?.timezone || "UTC", new Date());
  await db.creditUsage.deleteMany({ where: { userId, day } });
  await audit(admin.email, "user.reset_today", t.user.email);
  refresh();
  return ok("رجع رصيد هالفترة كامل.");
}

/** Delete an account and everything it owns. The owner types the email to confirm. */
export async function deleteUserAction(userId: string, confirmEmail: string): Promise<AdminResult> {
  const admin = await requireAdmin();
  const t = await target(userId);
  if (!t.user) return t.error ?? fail("المستخدم مش موجود.");
  if (protectedAccount(t.user.email)) return fail("ما بتقدر تحذف حساب أدمن.");
  if (confirmEmail.trim().toLowerCase() !== t.user.email.toLowerCase()) return fail("الإيميل اللي كتبته مش مطابق.");
  await db.user.delete({ where: { id: userId } });
  await audit(admin.email, "user.delete", t.user.email);
  refresh();
  return ok("انحذف الحساب وكل بياناته.");
}

/** Save the settings form. Empty number fields mean «back to the default». */
export async function saveSettingsAction(_prev: AdminResult, form: FormData): Promise<AdminResult> {
  const admin = await requireAdmin();
  const num = (k: keyof RuntimeSettings) => {
    const raw = String(form.get(k) ?? "").trim();
    return raw === "" ? (SETTING_DEFAULTS[k] as number) : Math.floor(Number(raw));
  };
  const numbers = { freeDailyCredits: num("freeDailyCredits"), proDailyCredits: num("proDailyCredits"), freeMaxPhotos: num("freeMaxPhotos"), proMaxPhotos: num("proMaxPhotos"), guestMessages: num("guestMessages") };
  if (Object.values(numbers).some((n) => !Number.isFinite(n) || n < 0)) return fail("الأرقام لازم تكون صفر أو أكثر.");
  if (numbers.freeMaxPhotos > 20 || numbers.proMaxPhotos > 20) return fail("أقصى عدد صور بالرسالة 20.");
  if (numbers.guestMessages > 50) return fail("رسائل الضيف أقصاها 50.");
  const maintenance = form.get("maintenance") === "on";
  const minutes = Math.max(0, Math.min(60 * 24 * 7, Math.floor(Number(form.get("maintenanceMinutes") ?? 0)) || 0));
  const keepUntil = String(form.get("maintenanceUntil") ?? ""); // the estimate already saved (kept when the minutes box is left empty)
  const maintenanceUntil = !maintenance ? "" : minutes ? new Date(Date.now() + minutes * 60_000).toISOString() : keepUntil;
  const saved = await saveSettings({ ...numbers, maintenance, maintenanceUntil, maintenanceMessage: String(form.get("maintenanceMessage") ?? ""), announcement: String(form.get("announcement") ?? "").trim(), pagesDown: form.getAll("pagesDown").map(String).filter((k) => MAINTENANCE_PAGE_KEYS.includes(k)), pagesMessage: String(form.get("pagesMessage") ?? ""), linkCheck: form.get("linkCheck") === "on" });
  await audit(admin.email, "settings.save", null, JSON.stringify(saved).slice(0, 280));
  refresh();
  return ok("انحفظت الإعدادات وبتشتغل فوراً.");
}

/** Block an address by hand — for a number of hours, or for good when the hours box is empty. */
export async function blockIpAction(_prev: AdminResult, form: FormData): Promise<AdminResult> {
  const admin = await requireAdmin();
  const ip = String(form.get("ip") ?? "").trim().toLowerCase();
  if (!/^[0-9a-f:.]{3,45}$/.test(ip) || !(net.isIP(ip) > 0)) return fail("هاد مش عنوان IP صحيح.");
  if (isUnblockable(ip)) return fail("ما بتقدر تحظر الجهاز المحلي.");
  const hours = Math.floor(Number(form.get("hours") ?? 0)) || 0;
  const until = hours > 0 ? new Date(Date.now() + Math.min(hours, 24 * 365) * 3600_000) : null;
  const reason = String(form.get("reason") ?? "").trim().slice(0, 120) || null;
  await db.blockedIp.upsert({ where: { ip }, update: { until, reason, auto: false }, create: { ip, until, reason } });
  dropBlockedCache();
  await audit(admin.email, "ip.block", ip, `${hours ? `${hours}h` : "دائم"}${reason ? ` · ${reason}` : ""}`);
  refresh();
  return ok(hours ? `انحظر ${ip} لمدة ${hours} ساعة.` : `انحظر ${ip} بشكل دائم.`);
}

export async function unblockIpAction(ip: string): Promise<AdminResult> {
  const admin = await requireAdmin();
  await db.blockedIp.deleteMany({ where: { ip } });
  dropBlockedCache();
  await audit(admin.email, "ip.unblock", ip);
  refresh();
  return ok(`انفكّ الحظر عن ${ip}.`);
}

/** Answer a support ticket (optionally closing it). The person is notified. */
export async function replySupportAction(id: string, text: string, close: boolean): Promise<AdminResult> {
  const admin = await requireAdmin();
  try {
    await adminReply(id, text, close);
  } catch {
    return fail("ما انبعت الرد (النص فاضي أو التذكرة مش موجودة).");
  }
  await audit(admin.email, "support.reply", id, close ? "وسكّرها" : null);
  refresh();
  return ok(close ? "انبعت الرد وتسكّرت التذكرة." : "انبعت الرد.");
}

export async function closeSupportAction(id: string): Promise<AdminResult> {
  const admin = await requireAdmin();
  try {
    await adminClose(id);
  } catch {
    return fail("التذكرة مسكّرة أو مش موجودة.");
  }
  await audit(admin.email, "support.close", id);
  refresh();
  return ok("تسكّرت.");
}
