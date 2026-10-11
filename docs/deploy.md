# Oplex على Vercel + Supabase

الكود جاهز. اللي ناقص هو حساباتك ومفاتيحك، وهدول بتعملهم إنت.

## ليش بالشكل هيك
Vercel ما فيه قرص ثابت، فملفات القاعدة والصور المحلية ما بتنفع هناك.
- **القاعدة:** Supabase Postgres. بنتصل فيها بعنوانين: عنوان **مُجمَّع** (pooler) للتطبيق، وعنوان **مباشر/جلسة** للـmigrations.
- **الصور:** Supabase Storage، bucket **خاص** اسمه `uploads` (بينعمل لحاله بأول صورة). بتنخدم فقط من `/api/uploads/:id` بعد التأكد إنها لصاحبها.

## الخطوات
1. **Supabase:** سجّل بـ supabase.com ← **New project**. اختار منطقة قريبة من Vercel (**East US / N. Virginia**) وحط كلمة سر للقاعدة (احفظها).
2. **عناوين القاعدة:** افتح المشروع ← زر **Connect** (أو Settings ← Database ← Connection string). بدك اتنين:
   - **Transaction pooler** (منفذ `6543`) ← هذا `DATABASE_URL`.
   - **Session pooler** (منفذ `5432`) ← هذا `DIRECT_URL` (للـmigrations). لا تستعمل "Direct connection": هو IPv6 فقط وVercel ما بيوصله.
   بدّل `[YOUR-PASSWORD]` بكلمة السر. إذا فيها رموز خاصة (`@ : / #`) اكتبها URL-encoded.
3. **مفاتيح التخزين:** Settings ← API: **Project URL** ← `SUPABASE_URL`، و**service_role** ← `SUPABASE_SERVICE_ROLE_KEY` (سري جداً، لا تحطه بأي مكان عام).
4. **Vercel:** Project ← Settings ← Environment Variables (للـProduction والـPreview):

| المتغير | القيمة |
|---|---|
| `DATABASE_URL` | عنوان الـTransaction pooler |
| `DIRECT_URL` | عنوان الـSession pooler |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | من الخطوة 3 |
| `BETTER_AUTH_SECRET` | سلسلة عشوائية 32+ حرف: `npx @better-auth/cli secret` |
| `BETTER_AUTH_URL` / `TRUSTED_ORIGINS` | رابط الموقع النهائي `https://…` |
| `AI_PROVIDER` / `AI_API_KEY` (+ `AI_MODEL`…) | مثل `.env` المحلي |
| `SCHEDULER` | `off` |
| `CRON_SECRET` | سلسلة عشوائية 16+ حرف |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | `npm run push:keys` مرة وحدة |
| `ADMIN_EMAILS` | إيميلك |
| `SAFE_BROWSING_API_KEY` (اختياري) | مفتاح Google Safe Browsing لفحص الروابط |
| `AI_TRANSCRIBE_MODEL` (اختياري) | موديل تحويل صوت الفيديو لنص (Groq: `whisper-large-v3-turbo`) |
| `CREDIT_WINDOW_HOURS` / `FREE_DAILY_CREDITS` / `PRO_DAILY_CREDITS` (اختياري) | مدة فترة الرصيد (4 ساعات) وحدّ كل فترة (30 مجاني، 200 Pro) |
| `PAYMENT_URL` / `PAYMENT_CONTACT` | موقع الدفع وواتساب/تواصل |

5. **انشر** (أو Redeploy). الـbuild بيشغّل `prisma migrate deploy` على Supabase وبعدها `next build`.
6. **اختبر:** سجّل حساب، ابعت رسالة وصورة، وافتح `/admin`.

## الإيميل (رمز التأكيد ونسيان كلمة المرور)
### بدون دومين: عبر Gmail (الأسهل)
1. حسابك على Google ← **الأمان (Security)** ← فعّل **التحقق بخطوتين (2-Step Verification)**.
2. بنفس الصفحة ← **كلمات مرور التطبيقات (App passwords)** ← أنشئ وحدة (اسمها Oplex). بتطلعلك 16 حرف.
3. على Vercel ضيف: `SMTP_USER` = إيميلك `you@gmail.com`، و`SMTP_PASS` = الـ16 حرف (بدون أو مع فراغات، بينفع). وبتعمل Redeploy.
4. الرسائل بتنبعت من إيميلك لأي حدا، بحدّ تقريباً **500 رسالة باليوم** (كافي هلق). **لا تحط كلمة سر حسابك العادية**، بس كلمة سر التطبيق.

### أو عبر Resend (لما يصير عندك دومين)
رمز التأكيد بعد التسجيل ورمز استرجاع كلمة المرور بينبعتوا بالإيميل عبر **Resend**:
1. سجّل بـ resend.com ← **API Keys** ← أنشئ مفتاح.
2. على Vercel ضيف `RESEND_API_KEY` و`EMAIL_FROM` (مثلاً `Oplex <no-reply@موقعك.com>`).
3. **عشان توصل لأي إيميل لازم تثبّت دومين بـResend** (Domains ← Add) وتستخدم عنوان منه. بدون دومين، العنوان الافتراضي `onboarding@resend.dev` بيوصل لإيميل حسابك بـResend بس (بيكفي للتجربة).
4. **بدون `RESEND_API_KEY` ما بينبعت شي وتأكيد الإيميل بيضل مطفي** (التسجيل بيشتغل متل قبل). أول ما تحط المفتاح، كل حساب جديد لازم يأكّد بريده.
5. الحسابات الموجودة قبل التفعيل بتنحسب مؤكّدة تلقائياً (الـmigration `auth_extras`)، فما حدا بينقفل.

التحقق بخطوتين (تطبيق مصادقة) ما بيحتاج إيميل، وبيشتغل دايماً من الإعدادات ← الأمان.

## حالة قاعدة Supabase الحالية
مشروع **oplex** (`hcdgvjpqcsdcdeuymcvn`، سيول) جاهز: كل الـmigrations مطبّقة ومسجّلة بـ`_prisma_migrations` (فـ`prisma migrate deploy` على Vercel ما بيعمل شي إلا إذا أضفت migration جديدة). RLS مفعّل على كل الجداول بدون policies، يعني المفتاح العام ما بيقرأ ولا بيكتب شي، والتطبيق بيتصل مباشرة كـpostgres. **أي جدول جديد لازم يضيف `ENABLE ROW LEVEL SECURITY` بالـmigration تاعه.**
باقي عليك بس: كلمة سر القاعدة (Settings ← Database ← Reset database password) وعنواني الـpooler.

## التطوير المحلي
القاعدة محلياً Postgres بدون تنصيب (PGlite): شغّل **`npm run dev:db`** بترمنال لحاله وخليه شغّال، وبعدها **`npm run dev`**. بياناتك بتنحفظ بـ`.data/pgdata`. (أو أي Postgres عندك: غيّر `DATABASE_URL`، ونفّذ `npx prisma migrate deploy`.)
الاختبارات (`npm test`) بتعمل قاعدة مؤقتة بالذاكرة لكل ملف، فما بتلمس بياناتك.

## الإشعارات والتذكيرات المجدولة
التذكيرات بتنبعت من `/api/cron/tick` (بدها استدعاء كل دقيقة تقريباً):
- **Vercel Pro:** ضيف `vercel.json`:
  ```json
  { "crons": [{ "path": "/api/cron/tick", "schedule": "* * * * *" }] }
  ```
- **Hobby المجانية:** الـcron عندها مرة باليوم. استعمل cron-job.org: `GET https://موقعك/api/cron/tick` كل دقيقة مع هيدر `Authorization: Bearer <CRON_SECRET>`.

## قبل ما تفتح للناس
- حدود الضيف ومعدّل الطلبات بالذاكرة داخل كل instance، فبتضعف على Vercel. للجدية: Upstash Redis.
- بيانات التطوير القديمة (SQLite) ما انتقلت. القاعدة الجديدة بتبدأ فاضية.
- حذف حساب من `/admin` بيحذف سجلاته بس صوره بالـStorage بتضل.
- راقب حدود Supabase المجانية (حجم القاعدة 500MB، وتوقف المشروع بعد أسبوع بدون نشاط).

## الوضع الصوتي (Voice mode)

- التفريغ الصوتي (Whisper) والمحادثة يشتغلوا بنفس مفتاح `AI_API_KEY` بدون إعداد إضافي.
- **الصوت العصبي (Groq Orpheus):** لازم مدير حساب Groq يوافق مرة وحدة على شروط الموديلين، وإلا بيرجع الموقع لصوت المتصفح تلقائياً:
  - https://console.groq.com/playground?model=canopylabs%2Forpheus-arabic-saudi
  - https://console.groq.com/playground?model=canopylabs%2Forpheus-v1-english
- مع `AI_PROVIDER=openai` بيستخدم `gpt-4o-mini-tts`. الميكروفون بيحتاج HTTPS (Vercel تمام، و localhost تمام).
