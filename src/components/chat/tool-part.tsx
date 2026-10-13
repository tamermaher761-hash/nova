"use client";

import { DateTime } from "luxon";
import { formatWhen, type Card } from "@/lib/format/when";
import { useState, useTransition } from "react";
import type { UIMessage } from "ai";
import { decideAction } from "@/server/actions/chat";
import { useLocale, useT } from "@/lib/i18n/client";

const RUNNING_LABEL: Record<string, string> = {
  get_agenda: "عم شوف جدولك",
  search_events: "عم دوّر بمواعيدك",
  search_tasks: "عم دوّر بمهامك",
  list_tasks: "عم شوف مهامك",
  create_event: "عم ضيف الموعد",
  update_event: "عم عدّل الموعد",
  delete_event: "حذف موعد",
  create_task: "عم ضيف المهمة",
  update_task: "عم عدّل المهمة",
  complete_task: "عم علّم المهمة",
  delete_task: "حذف مهمة",
  create_reminder: "عم ضبّط التذكير",
  list_reminders: "عم شوف تذكيراتك",
  remember: "عم سجّل بالذاكرة",
  forget_memory: "حذف من الذاكرة",
  find_free_time: "عم دوّر على وقت فاضي",
  what_should_i_do_now: "عم فكّر شو الأنسب هلق",
  resolve_follow_up: "تمام",
  ask_user: "سؤال",
  get_weather: "عم شوف الطقس",
  calculate: "عم أحسبها بدقة",
  get_activity: "عم شوف خطواتك وحركتك",
  route_to: "عم أحسب المسافة",
  find_nearby: "عم أدوّر عالخريطة",
  search_history: "عم دوّر بمحادثاتنا",
  add_expense: "عم أسجّل المصروف",
  list_expenses: "عم شوف مصاريفك",
  expense_summary: "عم أحسب مصاريفك",
  delete_expense: "حذف مصروف",
  update_expense: "عم عدّل المصروف",
  set_budget: "عم ضبّط الميزانية",
  list_budgets: "عم شوف ميزانيتك",
  remove_budget: "عم شيل الميزانية",
  add_to_list: "عم ضيف للقائمة",
  show_lists: "عم شوف قوائمك",
  update_list: "عم حدّث القائمة",
  clear_done_items: "عم نظّف القائمة",
  delete_list: "حذف قائمة",
  save_note: "عم احفظ الملاحظة",
  find_notes: "عم دوّر بملاحظاتك",
  delete_note: "حذف ملاحظة",
  create_habit: "عم ضيف العادة",
  log_habit: "عم سجّل العادة",
  list_habits: "عم شوف عاداتك",
  delete_habit: "حذف عادة",
  daily_brief: "عم جهّز الملخص",
  create_events: "عم ضيف المواعيد",
  browser_search: "عم دوّر عالنت",
  check_link: "عم أفتح الرابط وأفحصه",
  save_place: "عم احفظ المكان",
  where_was_i: "عم شوف وين رحت",
  delete_place: "عم انسى المكان",
  create_goal: "عم خطّطلك الهدف",
  list_goals: "عم شوف أهدافك",
  complete_milestone: "عم حدّث الهدف",
  set_goal_status: "عم حدّث الهدف",
  link_task_to_goal: "عم اربط المهمة بالهدف",
  delete_goal: "حذف هدف",
};

type ToolOutput = {
  status?: string;
  message?: string;
  summary?: string;
  pending_action_id?: string;
  error?: string;
  card?: Card;
  question?: string;
};

type AskInput = { question?: string; options?: { label: string; value: string }[] };

/** Renders one tool call inside an assistant message. */
export function ToolPart({
  name,
  state,
  output,
  decided,
  onDecided,
  index = 0,
  input,
  canAnswer = false,
  onAnswer,
}: {
  name: string;
  state: string;
  output: unknown;
  index?: number; // position among the tool calls of one message → staggered reveal
  input?: unknown;
  canAnswer?: boolean;
  onAnswer?: (value: string) => void;
  decided?: string;
  onDecided: (pendingId: string, status: string, message: UIMessage | null) => void;
}) {
  const t = useT();
  if (name === "ask_user") {
    const a = (input ?? {}) as AskInput;
    if (!a.question || !a.options?.length) return null;
    return <AskCard question={a.question} options={a.options} enabled={canAnswer} onAnswer={onAnswer} />;
  }
  if (state !== "output-available" && state !== "output-error") {
    return (
      <Chip>
        <span className="nova-orb size-1 rounded-full bg-accent" aria-hidden /> {RUNNING_LABEL[name] ? t(RUNNING_LABEL[name]) : t("لحظة")}…
      </Chip>
    );
  }
  const out = (output ?? {}) as ToolOutput;
  if (name === "get_weather") return isWeather(output) ? <WeatherCard w={output} /> : null;
  if (name === "find_nearby") return <Chip>{t("دوّرت عالخريطة")}</Chip>;
  if (name === "browser_search") return <Chip>{t("بحثت عالنت")}</Chip>;
  if (name === "check_link") {
    const r = output as { final_url?: string; safety?: { level?: string }; error?: string } | undefined;
    if (!r?.final_url || !r.safety?.level) return null;
    let host = r.final_url;
    try {
      host = new URL(r.final_url).hostname.replace(/^www\./, "");
    } catch {
      /* show it as is */
    }
    const level = r.safety.level;
    return (
      <div dir="ltr" className={`nova-fade inline-flex max-w-full items-center gap-2 text-xs ${level === "danger" ? "text-danger" : level === "caution" ? "text-foreground/80" : "text-faint"}`}>
        <span aria-hidden>{level === "danger" ? "⛔" : level === "caution" ? "⚠️" : "🛡️"}</span>
        <span className="truncate">{host}</span>
        <span dir={undefined} className="shrink-0">· {level === "danger" ? t("خطر") : level === "caution" ? t("انتبه") : t("ما لقيت علامات خطر")}</span>
      </div>
    );
  }
  if (name === "search_history") return <Chip>{t("رجعت لمحادثاتنا القديمة")}</Chip>;
  if (["list_budgets", "show_lists", "find_notes", "list_habits", "daily_brief"].includes(name)) return <Chip>{t(RUNNING_LABEL[name] ?? "")}</Chip>;
  if (name === "expense_summary" || name === "list_expenses") return <Chip>{t("رجعت لمصاريفك")}</Chip>;
  if (name === "save_place" && (output as { saved?: string })?.saved) return <Chip tone="ok">{t("حفظت «{name}»", { name: (output as { saved: string }).saved })}</Chip>;
  if (name === "where_was_i") return <Chip>{t("رجعت لسجل أماكنك")}</Chip>;
  if (out.status === "done" && out.card) return <ResultCard card={out.card} index={index} />;
  if (out.status === "done" && out.message) return <Chip tone="ok">{t(out.message)}</Chip>;
  if (out.status === "needs_confirmation" && out.pending_action_id)
    return <ConfirmCard id={out.pending_action_id} summary={out.summary ?? ""} decided={decided} onDecided={onDecided} />;
  if (["get_agenda", "search_events", "search_tasks", "list_tasks", "list_reminders", "find_free_time", "what_should_i_do_now", "list_goals"].includes(name))
    return (
      <Chip>{t(RUNNING_LABEL[name] ?? "")}</Chip>
    );
  return null; // duplicates / errors are explained by the assistant's text
}

function Chip({ children, tone }: { children: React.ReactNode; tone?: "ok" }) {
  return (
    <div className={`nova-fade inline-flex max-w-full items-center gap-2 text-xs ${tone === "ok" ? "text-muted" : "text-faint"}`}>
      {children}
    </div>
  );
}

function ConfirmCard({
  id,
  summary,
  decided,
  onDecided,
}: {
  id: string;
  summary: string;
  decided?: string;
  onDecided: (pendingId: string, status: string, message: UIMessage | null) => void;
}) {
  const t = useT();
  const [pending, start] = useTransition();
  const [local, setLocal] = useState<string | undefined>(decided);
  const status = local ?? decided;
  const open = !status || status === "AWAITING_CONFIRMATION";

  const decide = (approve: boolean) =>
    start(async () => {
      const r = await decideAction(id, approve);
      setLocal(r.status);
      onDecided(id, r.status, r.message);
    });

  return (
    <div className="nova-pop w-full max-w-md border-y border-line py-5">
      <p className="eyebrow">{t("بحاجة لموافقتك")}</p>
      <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed">{summary.split("\n").map((l) => t(l)).join("\n")}</p>
      {open ? (
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={() => decide(true)}
            className="h-10 rounded-full bg-accent px-6 text-sm text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {t("تأكيد")}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => decide(false)}
            className="h-10 rounded-full px-5 text-sm text-muted transition-colors hover:text-foreground disabled:opacity-60"
          >
            {t("إلغاء")}
          </button>
        </div>
      ) : (
        <p className="mt-3 text-xs text-faint">
          {status === "EXECUTED" ? t("تم") : status === "REJECTED" ? t("انلغى") : status === "EXPIRED" ? t("انتهت الصلاحية") : status === "FAILED" ? t("فشل التنفيذ") : t("تم")}
        </p>
      )}
    </div>
  );
}

const KIND_LABEL: Record<Card["kind"], string> = { event: "موعد", task: "مهمة", reminder: "تذكير", memory: "ذاكرة", goal: "هدف" };

/** Goal: a thin progress line and its milestones, numbered, revealed one by one. */
function GoalCard({ card, index }: { card: Card; index: number }) {
  const t = useT();
  const base = Math.min(index, 8) * 300;
  return (
    <div className="nova-pop w-full max-w-md border-t border-line pt-5" style={{ animationDelay: `${base}ms` }}>
      <div className="flex items-baseline justify-between gap-4">
        <p className="eyebrow">
          {t(card.verb)} {t(KIND_LABEL.goal)}
        </p>
        <span className="text-xs tabular-nums text-muted">{card.progress ?? 0}%</span>
      </div>
      <p className="mt-2 text-xl font-light">{card.title}</p>
      <div className="mt-4 h-px bg-line-strong">
        <div className="nova-grow h-px bg-accent" style={{ width: `${card.progress ?? 0}%`, animationDelay: `${base + 200}ms` }} />
      </div>
      {card.steps?.length ? (
        <ol className="mt-4">
          {card.steps.map((s, i) => (
            <li key={i} className="nova-rise flex items-baseline gap-4 border-b border-line py-3 text-[15px] last:border-0" style={{ animationDelay: `${base + 300 + i * 160}ms` }}>
              <span className="w-5 shrink-0 text-xs tabular-nums text-faint">{String(i + 1).padStart(2, "0")}</span>
              <span className="truncate">{s}</span>
            </li>
          ))}
        </ol>
      ) : null}
      {card.meta?.length ? <p className="mt-3 flex flex-wrap gap-x-4 text-xs text-faint">{card.meta.map((m) => <span key={m}>{t(m).replace(/^[^\p{L}\p{N}]+/u, "")}</span>)}</p> : null}
    </div>
  );
}

/** A finished add/edit, typeset like a ledger line; several in one reply read as one list. */
function ResultCard({ card, index }: { card: Card; index: number }) {
  const t = useT();
  const locale = useLocale();
  if (card.kind === "goal") return <GoalCard card={card} index={index} />;
  const today = DateTime.local().toISODate() ?? "";
  const when = card.date ? formatWhen(card.date, card.time, today, locale, t) : null;
  const meta = (card.meta ?? []).map((m) => t(m).replace(/^[^\p{L}\p{N}~]+/u, "")); // drop emoji prefixes
  const warn = meta.filter((m) => m.startsWith(t("بيتعارض")));
  return (
    <div className="nova-pop flex w-full max-w-md items-baseline gap-5 border-t border-line py-4" style={{ animationDelay: `${Math.min(index, 8) * 300}ms` }}>
      <span className="w-14 shrink-0 text-[11px] text-faint">{t(KIND_LABEL[card.kind])}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px]">{card.title}</p>
        {(when || meta.length > 0) && (
          <p suppressHydrationWarning className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted">
            {when && (
              <span suppressHydrationWarning>
                {when.rel ? <span className="text-foreground">{when.rel}</span> : null}
                {when.rel ? " · " : ""}
                {when.full}
                {when.time ? ` · ${when.time}` : ""}
              </span>
            )}
            {meta.filter((m) => !warn.includes(m)).map((m) => (
              <span key={m}>{m}</span>
            ))}
          </p>
        )}
        {warn.map((w) => (
          <p key={w} className="mt-1.5 text-xs text-danger">
            {w}
          </p>
        ))}
      </div>
      <span className="text-[11px] text-faint">{t(card.verb)}</span>
    </div>
  );
}

/** Clarifying question with tappable answers (the tap is sent as the user's next message). */
function AskCard({
  question,
  options,
  enabled,
  onAnswer,
}: {
  question: string;
  options: { label: string; value: string }[];
  enabled: boolean;
  onAnswer?: (v: string) => void;
}) {
  return (
    <div className="nova-pop w-full max-w-md border-t border-line pt-5">
      <p className="text-[17px] font-light leading-relaxed">{question}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            disabled={!enabled}
            onClick={() => onAnswer?.(o.value)}
            className="rounded-full border border-line-strong px-4 py-2 text-sm transition-colors duration-300 enabled:hover:border-accent enabled:hover:text-accent disabled:opacity-30"
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

type Weather = {
  place: string;
  now: { temp_c: number; feels_like_c: number; humidity: number; wind_kmh: number; sky: string };
  days: { date: string; min_c: number; max_c: number; rain_chance: number; sky: string }[];
};
const isWeather = (o: unknown): o is Weather => !!o && typeof o === "object" && "now" in o && "days" in o;

/** Weather, typeset: one big light number, the rest in quiet lines. */
function WeatherCard({ w }: { w: Weather }) {
  const t = useT();
  const locale = useLocale();
  const today = DateTime.local().toISODate();
  return (
    <div className="nova-pop w-full max-w-md border-t border-line pt-5">
      <p className="eyebrow">{t("الطقس · {place}", { place: w.place })}</p>
      <div className="mt-3 flex items-end gap-5">
        <span className="text-5xl font-extralight tabular-nums leading-none">{w.now.temp_c}°</span>
        <span className="pb-1 text-sm text-muted">
          {t("{sky} · بتحسها {feels}° · رطوبة {humidity}% · رياح {wind} كم/س", { sky: w.now.sky, feels: w.now.feels_like_c, humidity: w.now.humidity, wind: w.now.wind_kmh })}
        </span>
      </div>
      <ul className="mt-5">
        {w.days.map((d) => (
          <li key={d.date} className="flex items-baseline gap-4 border-b border-line py-2.5 text-sm last:border-0">
            <span className="w-16 shrink-0 text-xs text-faint">{d.date === today ? t("اليوم") : DateTime.fromISO(d.date).setLocale(locale).toFormat("cccc")}</span>
            <span className="flex-1 text-muted">{d.sky}{d.rain_chance >= 30 ? t("· مطر {rain_chance}%", { rain_chance: d.rain_chance }) : ""}</span>
            <span className="tabular-nums">
              {d.max_c}° <span className="text-faint">/ {d.min_c}°</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
