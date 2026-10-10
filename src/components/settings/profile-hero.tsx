import { Globe, MapPin, Sparkles } from "lucide-react";
import { getT } from "@/lib/i18n/server";

/** The top of the settings page: who you are, and the few things that shape everything else, at a glance. */
export async function ProfileHero({ name, email, assistant, timezone, location, tracking }: { name: string; email: string; assistant: string; timezone: string; location: boolean; tracking: boolean }) {
  const t = await getT();
  const chips = [
    { icon: Sparkles, text: t("مساعدك: {assistant}", { assistant }), on: true },
    { icon: Globe, text: timezone, on: true },
    { icon: MapPin, text: location ? (tracking ? t("الموقع والحركة شغّالين") : t("الموقع شغّال")) : t("الموقع مطفي"), on: location },
  ];
  return (
    <div className="mb-12 flex flex-col gap-6 md:flex-row md:items-center md:gap-8">
      <span className="nova-avatar" aria-hidden>
        <span>{(name || email || t("؟")).trim().charAt(0).toUpperCase()}</span>
      </span>
      <div className="min-w-0">
        <p className="eyebrow mb-2">{t("الإعدادات")}</p>
        <h1 className="truncate text-4xl font-light tracking-tight md:text-5xl">{name || t("على ذوقك.")}</h1>
        <p dir="ltr" className="mt-2 truncate text-start text-[14px] font-light text-faint">
          {email}
        </p>
        <ul className="nova-stagger mt-5 flex flex-wrap gap-2">
          {chips.map(({ icon: Icon, text, on }) => (
            <li key={text} className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[12.5px] font-light ${on ? "border-accent/25 text-foreground" : "border-line text-faint"}`}>
              <Icon className={`size-[13px] ${on ? "text-accent" : ""}`} strokeWidth={1.6} aria-hidden />
              <span dir="auto">{text}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
