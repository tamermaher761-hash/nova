import "server-only";
import { env } from "@/lib/env";

/**
 * The business, in numbers. A «credit» is roughly one chat message: a plain message costs 1, a photo about 3, a hard question one
 * more. Everything below comes from the environment, so prices and limits can change without touching code.
 */
export type PlanId = "FREE" | "PRO";
export type Plan = { id: PlanId; name: string; dailyCredits: number; maxPhotos: number; activity: boolean; priceUsd: number };

export const PLANS: Record<PlanId, Plan> = {
  FREE: { id: "FREE", name: "مجاني", dailyCredits: env.FREE_DAILY_CREDITS, maxPhotos: 3, activity: false, priceUsd: 0 },
  PRO: { id: "PRO", name: "Pro", dailyCredits: env.PRO_DAILY_CREDITS, maxPhotos: 20, activity: true, priceUsd: env.PRO_PRICE_USD },
};
export const PRO_DAYS = 30;

export type RequestKind = "PRO_MONTH" | "PACK_S" | "PACK_L";
export const CATALOG: Record<RequestKind, { label: string; amountUsd: number; credits: number; days: number }> = {
  PRO_MONTH: { label: "اشتراك Pro — شهر", amountUsd: env.PRO_PRICE_USD, credits: 0, days: PRO_DAYS },
  PACK_S: { label: `حزمة ${env.PACK_S_CREDITS} رصيد`, amountUsd: env.PACK_S_PRICE_USD, credits: env.PACK_S_CREDITS, days: 0 },
  PACK_L: { label: `حزمة ${env.PACK_L_CREDITS} رصيد`, amountUsd: env.PACK_L_PRICE_USD, credits: env.PACK_L_CREDITS, days: 0 },
};
export const isRequestKind = (k: string): k is RequestKind => k in CATALOG;

/** What a message costs in credits (the same rules the pricing page explains). */
export const PHOTO_CREDITS = 3;
export const FRAME_CREDITS = 1;
export const VIDEO_BASE_CREDITS = 2;
export const MAX_MESSAGE_CREDITS = 40;
/** `photos` = pictures; `frames` = stills taken from a video (cheaper each, plus a small fee for «watching» it). */
export function messageCost(o: { math?: boolean; lesson?: boolean; exam?: boolean; deep?: boolean; live?: boolean; photos: number; frames?: number; /** answered by «Oplex Pro» (deeper thinking) */ proModel?: boolean }): number {
  let c = 1;
  if (o.math || o.lesson || o.exam || o.deep) c += 1; // long, careful answers
  if (o.live) c += 1; // a web search
  if (o.proModel) c += 1; // Oplex Pro thinks longer
  c += Math.max(0, o.photos) * PHOTO_CREDITS;
  if (o.frames && o.frames > 0) c += VIDEO_BASE_CREDITS + o.frames * FRAME_CREDITS;
  return Math.min(c, MAX_MESSAGE_CREDITS);
}

/** Who may open /admin. */
export const isAdminEmail = (email: string | null | undefined) =>
  Boolean(email) &&
  (env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(email!.toLowerCase());
