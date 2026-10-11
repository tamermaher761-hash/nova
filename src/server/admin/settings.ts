import "server-only";
import { db } from "@/server/db/client";
import { PLANS } from "@/server/billing/plans";
import { MAINTENANCE_PAGE_KEYS } from "@/lib/maintenance-pages";

/**
 * What the owner can change while the app runs. A value saved here wins over the .env default; clearing it goes back to the default.
 * Read often (every message), so it is cached for a few seconds and the cache is dropped on save.
 */
export type RuntimeSettings = {
  freeDailyCredits: number;
  proDailyCredits: number;
  freeMaxPhotos: number;
  proMaxPhotos: number;
  /** Free messages for someone who hasn't signed in. */
  guestMessages: number;
  /** Chat is paused for everyone (the owner is fixing something); `maintenanceMessage` is shown instead. */
  maintenance: boolean;
  maintenanceMessage: string;
  /** When the owner expects to be back (ISO time), shown as a countdown. Empty = no estimate. */
  maintenanceUntil: string;
  /** Pages closed one by one (keys of MAINTENANCE_PAGES): the rest of the app keeps working. */
  pagesDown: string[];
  /** What the closed pages say. */
  pagesMessage: string;
  /** A line shown at the top of the app for everyone. Empty = none. */
  announcement: string;
  /** Oplex may open the links people send it (and check them for scams). */
  linkCheck: boolean;
};

export const SETTING_DEFAULTS: RuntimeSettings = {
  freeDailyCredits: PLANS.FREE.dailyCredits,
  proDailyCredits: PLANS.PRO.dailyCredits,
  freeMaxPhotos: PLANS.FREE.maxPhotos,
  proMaxPhotos: PLANS.PRO.maxPhotos,
  guestMessages: 4,
  maintenance: false,
  maintenanceMessage: "Oplex بالصيانة هلق، برجع بعد شوي.",
  maintenanceUntil: "",
  pagesDown: [],
  pagesMessage: "هالصفحة بالصيانة هلق، برجع بعد شوي.",
  announcement: "",
  linkCheck: true,
};

const NUMBERS = { freeDailyCredits: [0, 100_000], proDailyCredits: [0, 100_000], freeMaxPhotos: [0, 20], proMaxPhotos: [0, 20], guestMessages: [0, 50] } as const;

const TTL = 5_000;
let cache: { at: number; value: RuntimeSettings } | null = null;

function parse(rows: { key: string; value: string }[]): RuntimeSettings {
  const out: RuntimeSettings = { ...SETTING_DEFAULTS };
  for (const r of rows) {
    if (r.key in NUMBERS) {
      const [lo, hi] = NUMBERS[r.key as keyof typeof NUMBERS];
      const n = Math.floor(Number(r.value));
      if (Number.isFinite(n) && n >= lo && n <= hi) (out as Record<string, unknown>)[r.key] = n;
    } else if (r.key === "maintenance") out.maintenance = r.value === "true";
    else if (r.key === "maintenanceMessage" && r.value.trim()) out.maintenanceMessage = r.value.slice(0, 200);
    else if (r.key === "maintenanceUntil") out.maintenanceUntil = Number.isNaN(Date.parse(r.value)) ? "" : new Date(r.value).toISOString();
    else if (r.key === "pagesDown") out.pagesDown = [...new Set(r.value.split(",").map((k) => k.trim()).filter((k) => MAINTENANCE_PAGE_KEYS.includes(k)))];
    else if (r.key === "pagesMessage" && r.value.trim()) out.pagesMessage = r.value.slice(0, 200);
    else if (r.key === "linkCheck") out.linkCheck = r.value !== "false";
    else if (r.key === "announcement") out.announcement = r.value.slice(0, 200);
  }
  return out;
}

export async function getSettings(): Promise<RuntimeSettings> {
  if (cache && Date.now() - cache.at < TTL) return cache.value;
  const value = parse(await db.appSetting.findMany());
  cache = { at: Date.now(), value };
  return value;
}

/** Save the values that differ from the defaults (a value equal to its default is removed, so a later .env change still applies). */
export async function saveSettings(input: Partial<RuntimeSettings>): Promise<RuntimeSettings> {
  const next = parse(Object.entries(input).map(([key, v]) => ({ key, value: String(v) })));
  const merged = { ...(await getSettings()), ...Object.fromEntries(Object.keys(input).map((k) => [k, next[k as keyof RuntimeSettings]])) } as RuntimeSettings;
  await db.$transaction(
    (Object.keys(SETTING_DEFAULTS) as (keyof RuntimeSettings)[]).map((key) => {
      const value = String(merged[key]);
      return value === String(SETTING_DEFAULTS[key])
        ? db.appSetting.deleteMany({ where: { key } })
        : db.appSetting.upsert({ where: { key }, update: { value }, create: { key, value } });
    }),
  );
  cache = null;
  return getSettings();
}

export const dropSettingsCache = () => {
  cache = null;
};

export async function audit(actor: string, action: string, target?: string | null, detail?: string | null) {
  await db.auditLog.create({ data: { actor, action, target: target ?? null, detail: detail?.slice(0, 300) ?? null } });
}
