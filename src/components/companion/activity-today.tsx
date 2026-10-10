"use client";

import { useEffect, useState } from "react";
import { MODE_LABEL, type Mode } from "@/lib/motion/classify";
import { useT } from "@/lib/i18n/client";

type Today = { steps: number; walking_min: number; running_min: number; vehicle_min: number; vehicle_km: number; distance_on_foot_km: number; tracked_min: number };

/** Today's numbers under the switch — so you can see it working. */
export function ActivityToday() {
  const tx = useT();
  const [d, setD] = useState<{ today: Today; current: { mode: Mode; ageMin: number } | null } | null>(null);
  useEffect(() => {
    const load = () =>
      void fetch("/api/activity", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => j && setD(j))
        .catch(() => undefined);
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);
  if (!d) return null;
  const { today: t, current } = d;
  const n = (x: number) => x.toLocaleString("en-US");
  return (
    <div className="nova-fade border-b border-line py-4 text-sm">
      <p className="text-[22px] font-light tabular-nums">
        {n(t.steps)} <span className="text-sm text-faint">{tx("خطوة اليوم")}</span>
      </p>
      <p className="mt-1.5 text-faint">
        {t.tracked_min ? tx("مشي {v1} د · {v2} كم", { v1: n(t.walking_min + t.running_min), v2: n(t.distance_on_foot_km) }) : tx("لسا ما في قياس اليوم")}
        {t.vehicle_min ? tx("· سيارة {v1} د ({v2} كم)", { v1: n(t.vehicle_min), v2: n(t.vehicle_km) }) : ""}
        {t.tracked_min ? tx("· مقاس {v1} د", { v1: n(t.tracked_min) }) : ""}
      </p>
      {current && <p className="mt-1.5 text-muted">{tx("هلق: {mode}", { mode: tx(MODE_LABEL[current.mode]) })}</p>}
    </div>
  );
}
