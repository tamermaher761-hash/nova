/**
 * A realistic, fully-populated user (40 memories, 14 events, 18 tasks, 3 goals, 6 reminders, a summary, a style profile)
 * used by the context scenario tests and by scripts/measure-context.ts. Fixed "now": Thu 2026-10-08 12:00 Amman.
 * Import AFTER setupTestDatabase().
 */
export const NOW = new Date("2026-10-08T09:00:00Z");

const MEMORIES: [string, string][] = [
  ["FACT", "اسمه ماهر وعمره 24 سنة"], ["FACT", "ساكن بعمان بمنطقة الجبيهة"], ["FACT", "بيدرس هندسة حاسوب بالجامعة الأردنية سنة رابعة"], ["ROUTINE", "بيشتغل دوام جزئي من 9 الصبح لـ 1 الظهر"],
  ["RELATIONSHIP", "أخوه الكبير اسمه سامي وساكن بإربد"], ["RELATIONSHIP", "أمه اسمها سلوى وعيد ميلادها 13 تشرين الأول"], ["RELATIONSHIP", "أبوه اسمه خالد وبيشتغل مهندس مدني"], ["RELATIONSHIP", "أخته الصغيرة ليان بتدرس توجيهي"],
  ["RELATIONSHIP", "أعز صاحب إله اسمه أحمد وبيلعبوا كورة كل خميس"], ["RELATIONSHIP", "مديره بالشغل اسمه الأستاذ بسام"], ["PREFERENCE", "بيحب القهوة بدون سكر"], ["PREFERENCE", "بيحب الشاي بالنعنع بالليل"],
  ["PREFERENCE", "ما بيحب الأكل الحار"], ["PREFERENCE", "بيحب المنسف وبيفضل المقلوبة على الكبسة"], ["PREFERENCE", "بيفضل الدراسة بالليل بعد 10"], ["PREFERENCE", "بيحب يسمع موسيقى هادية وهو بيدرس"],
  ["ROUTINE", "بيروح الجيم الأحد والثلاثاء والخميس العصر"], ["ROUTINE", "بينام عادة الساعة 1 بعد منتصف الليل"], ["ROUTINE", "بيصحى الساعة 7 أيام الجامعة"], ["ROUTINE", "بيزور جدته كل جمعة بعد الصلاة"],
  ["GOAL", "بده يتعلم السباحة قبل نهاية السنة"], ["GOAL", "بده ينزل 5 كيلو قبل الصيف"], ["GOAL", "بده يخلص مشروع التخرج بحلول كانون الثاني"], ["GOAL", "بحلم يفتح شركة برمجيات"],
  ["FACT", "عنده سيارة هيونداي أكسنت موديل 2015"], ["FACT", "فصيلة دمه O+ وما عنده حساسية"], ["FACT", "بيحكي عربي وإنجليزي منيح"], ["PREFERENCE", "بيحب الأفلام الكوميدية وأفلام الخيال العلمي"],
  ["PREFERENCE", "بيفضل المواعيد الصبحية للدكتور"], ["PREFERENCE", "بيحب التذكيرات قبل ساعة من الموعد"], ["OTHER", "فريقه المفضل ريال مدريد"], ["OTHER", "بيحب السفر لتركيا وراح مرتين"],
  ["FACT", "إلو قطة اسمها لولو"], ["RELATIONSHIP", "خاله أبو عمر عنده مطعم بعمان"], ["ROUTINE", "بيحضر مباراة ريال مدريد كل ما تلعب"], ["PREFERENCE", "بيضايقه إذا حدا تأخر عن الموعد"],
  ["OTHER", "بيحب يستخدم لابتوب ماك للبرمجة"], ["FACT", "بيستخدم VS Code وبيبرمج بـ TypeScript و Python"], ["PREFERENCE", "بيحب الردود القصيرة والمباشرة"], ["ROUTINE", "بيشرب قهوة الصبح قبل أي شي"],
];

export async function seedProfile(userId: string, tz = "Asia/Amman") {
  const ctx = { userId, timezone: tz, actor: "USER" as const, now: NOW, name: "Maher" };
  const { db } = await import("@/server/db/client");
  const events = await import("@/server/services/event.service");
  const tasks = await import("@/server/services/task.service");
  const goals = await import("@/server/services/goal.service");
  const reminders = await import("@/server/services/reminder.service");
  const memory = await import("@/server/services/memory.service");
  const { getPreferences } = await import("@/server/services/preference.service");
  const { getMainConversation } = await import("@/server/services/conversation.service");

  const ev = (date: string, time: string | null, title: string, location?: string) => events.createEvent(ctx, { title, start: { date, time }, location });
  await ev("2026-10-08", "16:00", "محاضرة الفيزياء", "قاعة 3");
  await ev("2026-10-09", "10:00", "موعد دكتور الأسنان", "عيادة د. سمير");
  await ev("2026-10-09", "19:00", "عشاء مع أخوي سامي");
  await ev("2026-10-10", "09:00", "جيم");
  await ev("2026-10-11", "14:00", "اجتماع فريق المشروع");
  await ev("2026-10-12", "08:30", "امتحان الرياضيات");
  await ev("2026-10-13", "18:00", "عيد ميلاد أمي");
  await ev("2026-10-14", "11:00", "مراجعة الكود مع المدير");
  await ev("2026-10-15", "17:00", "كورة مع الشباب", "ملعب الجامعة");
  await ev("2026-10-16", "12:00", "غدا مع جدتي");
  await ev("2026-10-17", "09:00", "محاضرة الكيمياء", "قاعة 7");
  await ev("2026-10-18", "20:00", "فيلم مع أصحابي");
  await ev("2026-10-20", "10:00", "زيارة البنك");
  await ev("2026-10-21", "15:00", "تسليم المشروع");

  const tk = (title: string, date: string | null, priority = "MEDIUM", time: string | null = null) =>
    tasks.createTask({ ...ctx, now: new Date("2026-10-01T09:00:00Z") }, { title, due: date ? { date, time } : null, priority, estimatedMinutes: null, tags: [] });
  await tk("أسلّم واجب الخوارزميات", "2026-10-06", "HIGH");
  await tk("أشتري هدية لأمي", "2026-10-12");
  await tk("أحجز تذكرة لإربد", "2026-10-09");
  await tk("أراجع فصل الاحتمالات", "2026-10-11", "HIGH");
  await tk("أدفع فاتورة الكهرباء", "2026-10-10");
  await tk("أكتب تقرير المشروع", "2026-10-15", "HIGH");
  await tk("أغيّر زيت السيارة", "2026-10-17");
  await tk("أرجّع الكتاب للمكتبة", "2026-10-09", "LOW");
  await tk("أجهّز عرض التخرج", "2026-10-19", "URGENT");
  await tk("أتصل بالبنك", "2026-10-13");
  await tk("أنظّف الغرفة", null, "LOW");
  await tk("أرتّب ملفات اللابتوب", null, "LOW");
  await tk("أقرأ مقال عن Next.js", null);
  await tk("أسجل بكورس الذكاء الاصطناعي", "2026-10-25");
  await tk("أجدد اشتراك الجيم", "2026-10-14");
  await tk("أشتري حذاء رياضي", "2026-10-16", "LOW");
  await tk("أرسل السيرة الذاتية للشركة", "2026-10-12", "HIGH");
  await tk("أحضّر أسئلة للمقابلة", "2026-10-13", "HIGH");

  const goal = (title: string, why: string, targetDate: string, milestones: string[]) =>
    goals.createGoal(ctx, { title, why, targetDate, milestones: milestones.map((m, i) => ({ title: m, dueDate: `2026-${["10-25", "11-15", "12-01", "12-20", "12-28"][i % 5]}` })), firstTasks: [] });
  const g1 = await goal("أتعلم سباحة", "صحة وثقة بالنفس", "2026-12-31", ["أشترك بالمسبح", "أتعلم الطفو", "أسبح 25 متر", "أسبح 100 متر بدون توقف"]);
  await goal("أنزّل 5 كيلو", "قبل الصيف", "2027-04-30", ["أبدأ دايت متوازن", "أنزّل أول كيلو", "أنزّل 3 كيلو", "أوصل لهدفي"]);
  await goal("أخلّص مشروع التخرج", "تخرج السنة", "2027-01-20", ["أنهي التصميم", "أنهي الـ backend", "أنهي الواجهة", "أجرّب وأصلح", "أجهّز العرض"]);
  await goals.setMilestoneDone(ctx, g1.milestones[0].id, true);

  for (const [at, msg] of [["2026-10-08 18:00", "أدرس فيزياء"], ["2026-10-09 09:00", "موعد الدكتور بعد ساعة"], ["2026-10-10 08:00", "أنا رايح الجيم"], ["2026-10-11 20:00", "أكلم ماما"], ["2026-10-12 07:30", "أخذ الكتاب للامتحان"], ["2026-10-13 12:00", "أشتري كيك لعيد ميلاد أمي"]] as const) {
    const [date, time] = at.split(" ");
    await reminders.createReminder(ctx, { message: msg, at: { date, time } });
  }

  for (const [category, content] of MEMORIES) await memory.saveMemory({ ...ctx, actor: "AI" }, { content, category, reason: "test" });

  await getPreferences(userId);
  await db.userPreference.update({ where: { userId }, data: { autoMemory: true, styleProfile: "- لهجة شامية أردنية\n- رسائل قصيرة جدًا بدون رموز\n- بيستخدم كلمات مثل: يعني، هيك، شو\n- بدون إيموجي تقريبًا\n- بيحب الجواب المباشر" } });
  const conv = await getMainConversation(userId);
  await db.conversation.update({
    where: { id: conv.id },
    data: {
      summary:
        "- قرر ينقل موعد الدكتور لصباح الجمعة لأنه بيفضل الصبح، وانتظر تأكيد العيادة.\n- طلب خطة مراجعة لامتحان الرياضيات (10/12): اتفقوا على ساعتين كل مساء، وOplex وعدت تذكره الساعة 9.\n- متضايق من ضغط الجامعة بس معنوياته أحسن بعد ما رتبوا الأسبوع.\n- بيفكر يأجل زيارة البنك لما يخلص التسليم.",
      summarizedUntil: new Date("2026-10-05T10:00:00Z"),
    },
  });
  return { ctx, conversationId: conv.id };
}
