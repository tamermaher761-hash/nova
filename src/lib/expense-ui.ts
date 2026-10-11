/** How spending categories look in the app (no server code: used by pages and client components). */
export const CATEGORY_LABEL: Record<string, string> = {
  FOOD: "أكل ومطاعم",
  GROCERIES: "سوبرماركت",
  TRANSPORT: "مواصلات",
  FUEL: "بنزين",
  BILLS: "فواتير",
  RENT: "إيجار",
  SHOPPING: "تسوّق",
  HEALTH: "صحة",
  EDUCATION: "تعليم",
  ENTERTAINMENT: "ترفيه",
  TRAVEL: "سفر",
  TRANSFER: "تحويلات",
  SALARY: "راتب",
  OTHER: "أخرى",
};
export const CATEGORY_ORDER = ["FOOD", "GROCERIES", "TRANSPORT", "FUEL", "BILLS", "RENT", "SHOPPING", "HEALTH", "EDUCATION", "ENTERTAINMENT", "TRAVEL", "TRANSFER", "SALARY", "OTHER"] as const;

export const formatMoney = (n: number, locale: string) => new Intl.NumberFormat(locale === "ar" ? "ar-JO-u-nu-latn" : "en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 3 }).format(n);
