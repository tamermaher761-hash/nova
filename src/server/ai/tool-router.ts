import type { DateTime } from "luxon";
import { detectIntent, type Study } from "./context-select";

/**
 * The token diet. Most of what a request costs is the instructions and the tool definitions (~5k tokens) — and a chat
 * message like "مرحبا" needs none of them. So every message is planned BEFORE it is sent, with plain regexes (no LLM):
 *
 *   lite       chat, general knowledge, study, photos: a short system prompt, NO tools.
 *   organizer  anything about the agenda (events, tasks, reminders, goals): the organizer rules + only the tools it needs.
 *
 * Location / memory / "what did I say" tools join on their own cues, in either tier. A wrong guess is never fatal: when the
 * model claims it did something without a tool (or answers with nothing), the turn is retried ONCE with every tool.
 */
export type Plan = { tier: "mini" | "lite" | "organizer"; tools: string[]; why: string };

const RE = {
  event: /(موعد|مواعيد|اجتماع|محاضرة|امتحان|اختبار|مقابلة|رحلة|حفلة|عزيمة|حصة|دوام|عرس|سفر|حجز|appointment|meeting|exam|lecture|interview)/i,
  task: /(مهمة|مهام|مهماتي|تاسك|task|واجب|واجبات|ورايا|لازم (أ|ا)|بدي (أ|ا)(شتري|دفع|سلّم|سلم|اتصل|أتصل|ابعت|أبعت|خلص|أخلص)|اشتري|خلصت|خلّصت|أنجزت|انجزت|انتهيت من)/i,
  reminder: /(ذكّرني|ذكرني|ذكّريني|تذكير|تذكيرات|نبّهني|نبهني|remind)/i,
  goal: /(هدف|أهداف|اهداف|مرحلة|مراحل|بدي (أ|ا)تعلم|بدي (أ|ا)خسر|بدي (أ|ا)وفر|بدي (أ|ا)وصل|goal|milestone)/i,
  view: /(شو عندي|ايش عندي|جدولي|أجندتي|اجندتي|برنامجي|شو (ورايا|مبرمج)|فاضي|فراغ|شو (أ|ا)عمل|رتّب يومي|رتب يومي|خطة اليوم|خطتي|ملخص (يومي|الأسبوع))/i,
  create: /(ضيف|أضف|اضف|احجز|سجّل|سجل|حطلي|حط |أنشئ|انشئ|add |create |schedule)/i,
  edit: /(أجّل|أخّر|قدّم|انقل|عدّل|غيّر|بدّل|ألغ|لغي|احذف|امسح|شيل|(?<![ء-ي])(?:اجل|عدل|غير|بدل|الغ)(?![ء-ي])|cancel|delete|reschedule|move )/i,
  time: /(الساعة|\d{1,2}[:.]\d{2}|\d\s*(ص|م)(?![\p{L}])|الصبح|الظهر|العصر|المسا|بالليل)/iu,
  trivial: /^(مرحبا|مرحبًا|اهلا|أهلا|اهلين|أهلين|هلا|هاي|سلام|السلام عليكم|صباح الخير|صباح النور|مساء الخير|مسا الخير|مساء النور|تمام|شكرا|شكراً|يسلمو|مشكور|ممتاز|حلو|ماشي|اوك|أوكي|اه|آه|اها|أها|طيب|تسلم|يعطيك العافية|ok|okay|thanks|thx|hi|hello|هههه*|باي|مع السلامة|تصبح على خير|كيفك|كيف الحال|شو الأخبار|شو الاخبار|شو أخبارك|شو اخبارك|كيف حالك)(\s+يا\s+[^\s]+)?[\s!.؟?،😂👍❤️🙏]*$/i,
  followUp: /^(نعم|ايوه|أيوه|اه|آه|اي|لا|تمام|اوك|أوكي|ok|yes|no|هاد|هيك|ذاك|هاي|\d{1,2}([:.]\d{2})?|الساعة.{0,14})[\s!.؟?،]*$/i,
  answerish: /(?<![\p{L}])(?:نعم|ايوه|أيوه|اه|آه|لا|تمام|قائم|ثابت|انلغى|إنلغى|لغي|ألغ|الغ|تغير|تغيّر|تأجل|أجّل|اجل|صار|صارت|بدّل|بدل|الساعة|ok|yes|no)(?![\p{L}])|\d{1,2}[:.]\d{2}/iu,
  weather: /(طقس|الجو|حر|برد|مطر|شتي|شمس|ثلج|درجة|حرارة|رياح|بلبس|weather)/i,
  nearby: /(أقرب|اقرب|حولي|حوالي|جنبي|قريب (مني|من هون)|near me|nearest)/i,
  places: /(وين رحت|رحت وين|وين كنت|بيتي|احفظ المكان|هون بيتي|هاد (بيتي|شغلي|مكتبي))/i,
  history: /(قلتلك|قلتلّك|حكيتلك|حكيتلّك|حكينا|اتفقنا|ذكرت|بتتذكر|فاكر|زمان|قبل (شهر|أسبوع|اسبوع|فترة|مدة))/i,
  memory: /(تذكّر|تذكر|احفظ|انسى|إنسى|ذاكرة|بتعرف عني|بتعرفني|شو بتعرف)/i,
  personal: /(اسمي|بحب|بحبش|ما بحب|بشتغل|بدرس|ساكن|بسكن|عمري|أخوي|اخوي|أختي|اختي|امي|أمي|ابوي|أبوي|عيد ميلاد|هدفي|دايما|دايماً|بفضّل|بفضل)/i,
  dwell: /(كم (قعدت|قضيت|مضيت)|كم وقت (قعدت|قضيت))/,
  activity: /(كم خطوة|خطواتي|عدد خطوات|كم مشيت|مشيت كم|مشيت اليوم|ركضت|كم ركضت|كم كيلو مشيت|كم قعدت (بالسيارة|بالسياره|بسيارتي)|سياقة|سايق|ماشي ولا|شو عم أعمل|steps|walked)/i,
  route: /(كم باقي|قديش (بوصل|باقي|يبعد)|كم (يبعد|بعد)|كم بعيد|كم (بياخد|بتاخد|ياخد) (لل|عل|ع)|المسافة (لل|بين|من|إلى)|كم (دقيقة|وقت) (عل|لل|ل)|how far|distance to|eta)/i,
  calc: /(احسب|احسبلي|كم يساوي|كم حاصل|حاصل|ناتج|نسبة|بالمية|%|فايدة|فائدة|قسط|ضريبة|خصم|حوّل|حول (من|الى|إلى)|convert|calculate|\d\s*[+*×÷^]\s*\d)/i,
  link: /(https?:\/\/|www\.[a-z0-9-]+\.[a-z]{2,}|\b[a-z0-9-]{2,}\.(com|net|org|io|co|app|me|ly|xyz|info|dev|ai|gg|tv|ru|cn|tk|top|click|link|site|online|store|shop)(\/|\s|$))/i,
  money: /(صرفت|صرفنا|صرفي|مصروف|مصاريف|مصروفي|مصاريفي|دفعت|دفعنا|اشتريت|شريت|فاتورة|فواتير|وفّرت|وفرت|ميزانية|ميزانيتي|قبضت|راتبي|دخلي|كلّفني|كلفني|كلفتني|حسابي بالبنك|spen[dt]|spending|expenses?|budget|\bpaid\b|salary)/i,
  list: /(قائمة|قايمة|القائمة|لستة|ليستة|التسوق|اشتريت (ال|كل)|شطب|\blist\b)/i,
  note: /(ملاحظة|ملاحظات|دوّن|دون لي|سجّلي|سجلي|مذكرة|مذكرات|\bnotes?\b)/i,
  habit: /(عادة|عادات|عاداتي|سلسلة|سلسلتي|تمرّنت|تمرنت|خلصت رياضة|\bhabits?\b|\bstreak\b)/i,
  brief: /(شو يومي|كيف يومي|يومي (اليوم|بكرا)|ملخص|ملخّص|شو أسبوعي|شو اسبوعي|كيف كان (أسبوعي|اسبوعي|يومي)|راجع (أسبوعي|اسبوعي|يومي)|مراجعة (الأسبوع|الاسبوع|اليوم)|صباح الخير.{0,20}(شو|خطة|يومي)|\bbrief\b|summary of my)/i,
  live: /(سعر|أسعار|اسعار|أخبار|اخبار|خبر|نتيجة|نتايج|مباراة|ترتيب|دولار|يورو|ذهب|اليوم في|حاليا|حالياً|آخر|latest|news|price|score)/i,
};

const VIEW = ["get_agenda", "search_events", "list_tasks", "search_tasks"];
const CORE = ["get_agenda", "create_event", "update_event", "create_task", "update_task", "complete_task", "create_reminder", "ask_user"];
const GOALS = ["list_goals", "create_goal", "complete_milestone", "set_goal_status", "link_task_to_goal", "delete_goal"];

export function planTurn(
  text: string,
  recent: string,
  o: {
    now: DateTime;
    available: string[];
    awaitingFollowUp: boolean;
    autoMemory: boolean;
    locationHistory: boolean;
    /** The previous exchange used tools (a short reply like "نعم" belongs to it). */
    previousUsedTools: boolean;
    hasPhotos: boolean;
    study: Study;
  },
): Plan {
  const t = text.trim();
  const intent = detectIntent(t, recent, o.now);
  const short = t.length < 28 && RE.followUp.test(t);
  const picked = new Set<string>();
  const why: string[] = [];
  const add = (...names: string[]) => names.forEach((n) => picked.add(n));

  const E = RE.event.test(t) && !o.study.exam; // «اعملي امتحان…» is a request for an exam, not a calendar event
  const T = RE.task.test(t);
  const R = RE.reminder.test(t);
  const G = RE.goal.test(t);
  const V = RE.view.test(t) || intent.planning;
  const C = RE.create.test(t);
  const M = RE.edit.test(t);
  const dated = intent.dated && RE.time.test(t); // "الأحد الساعة 5" is an event even without the word «موعد»
  const answering = o.awaitingFollowUp && (short || (t.length <= 60 && RE.answerish.test(t)));
  const carry = o.previousUsedTools && !V && (short || (t.length < 40 && (RE.time.test(t) || intent.dated)) || (M && t.length < 60)); // «10 ص» / «بعد بكرا» answer the previous question

  // A pasted schedule: several lines with a date or a time on them («14/10/2026 | 08:15 | …»).
  const rows = t.split(/\n/).filter((l) => /\d{1,2}[/.-]\d{1,2}([/.-]\d{2,4})?/.test(l) || /\b\d{1,2}:\d{2}\b/.test(l)).length;
  const bulk = rows >= 3;

  const organizer = E || T || R || G || V || C || dated || bulk || (M && (intent.events || intent.tasks || carry)) || answering || carry;

  if (organizer) {
    why.push("organizer");
    const nounless = !E && !T && !R && !G;
    if (V || (E && !C && !M && !dated)) add(...VIEW);
    if (intent.planning) add("find_free_time", "what_should_i_do_now");

    // events: view/search, create unless the message only edits, edit/delete when it edits
    if (E || dated || (nounless && (C || answering || carry))) {
      add("search_events", "update_event");
      if (!M || C || dated) add("create_event");
      if (M) add("delete_event");
    }
    if (T || (nounless && carry)) {
      add("search_tasks", "update_task", "complete_task");
      if (!M || C) add("create_task", "list_tasks");
      if (M) add("delete_task");
    }
    if (R) {
      add("cancel_reminder", "list_reminders");
      if (!M || C) add("create_reminder");
    }
    if (M && nounless) add("search_events", "search_tasks", "update_event", "update_task", "delete_event", "delete_task", "complete_task", "cancel_reminder");
    if (G) add(...GOALS);
    if (bulk) add("create_events", "create_event", "search_events", "get_agenda");
    if (!picked.size) add(...CORE); // organizer message with nothing more specific → the usual set
    if (["create_event", "create_events", "create_task", "create_reminder"].some((n) => picked.has(n)) || M) add("ask_user");
    if (answering) add("resolve_follow_up", "update_event", "search_events");
  }

  if (RE.weather.test(t)) add("get_weather");
  if (RE.nearby.test(t)) add("find_nearby");
  if (RE.places.test(t) || intent.location) {
    if (RE.places.test(t) && o.locationHistory) add("where_was_i", "save_place", "delete_place");
    if (/(وين (انا|أنا)|موقعي|مكاني)/.test(t) && !picked.has("find_nearby")) add("get_weather"); // cheap: lets it check the place when asked
  }
  if (RE.activity.test(t)) add("get_activity");
  else if (RE.dwell.test(t) && o.locationHistory) add("where_was_i"); // «كم قعدت بالجامعة هالأسبوع؟»
  if (RE.route.test(t)) add("route_to");
  if (o.study.math || o.study.exam || o.hasPhotos || RE.calc.test(t)) add("calculate"); // exact arithmetic, never mental (a photo of a receipt or an exercise is full of numbers)
  if (RE.history.test(t)) add("search_history");
  if (RE.money.test(t)) add("add_expense", "list_expenses", "expense_summary", "delete_expense", "update_expense", "set_budget", "list_budgets", "remove_budget", "search_history"); // spending is its own topic: no organizer rules, just these tools
  if (RE.list.test(t)) add("add_to_list", "show_lists", "update_list", "clear_done_items", "delete_list");
  if (RE.note.test(t)) add("save_note", "find_notes", "delete_note");
  if (RE.habit.test(t)) add("create_habit", "log_habit", "list_habits", "delete_habit");
  if (RE.brief.test(t)) add("daily_brief");
  if (RE.memory.test(t) || (!o.autoMemory && RE.personal.test(t))) {
    add("remember");
    if (/(انسى|إنسى|احذف من|امسح من|شيل من)/.test(t)) add("forget_memory");
  }
  if (RE.link.test(t)) add("check_link"); // a link in the message: open it and check it
  if (RE.live.test(t) || o.study.live) add("browser_search"); // also when the person pressed «ابحث بالنت»

  const tools = o.available.filter((n) => picked.has(n));
  if (!organizer && tools.length) why.push("lite+" + tools.length);
  const mini = !organizer && !tools.length && !o.hasPhotos && !o.study.math && !o.study.lesson && !o.study.exam && !o.awaitingFollowUp && !o.previousUsedTools && t.length <= 30 && RE.trivial.test(t);
  return { tier: organizer ? "organizer" : mini ? "mini" : "lite", tools, why: why.join(",") || (mini ? "mini" : "lite") };
}

/** Every organizer tool (the retry after a miss, and `AI_TOOLS=all`). */
export const allTools = (available: string[]) => available;
