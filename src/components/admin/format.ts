export const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const n0 = (n: number) => n.toLocaleString("en-US");

/** «قبل 3 ساعات» — rough, for a table. */
export function ago(iso: string | null, now = Date.now()) {
  if (!iso) return "—";
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 60) return "هلق";
  if (s < 3600) return `قبل ${Math.floor(s / 60)} دقيقة`;
  if (s < 86400) return `قبل ${Math.floor(s / 3600)} ساعة`;
  if (s < 86400 * 60) return `قبل ${Math.floor(s / 86400)} يوم`;
  return new Date(iso).toLocaleDateString("ar-u-nu-latn", { dateStyle: "medium" });
}

export const when = (iso: string) => new Date(iso).toLocaleString("ar-u-nu-latn", { dateStyle: "medium", timeStyle: "short" });
