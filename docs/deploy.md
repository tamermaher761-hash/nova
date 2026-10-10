# NOVA على Vercel

الكود جاهز. اللي ناقص هو حساباتك (Vercel وTurso) ومفاتيحك، وهدول بتعملهم إنت.

## ليش Turso وBlob
Vercel ما فيه قرص ثابت: ملف `dev.db` وفولدر `.data/uploads` ما بينفعوا هناك.
- **القاعدة:** Turso (نفس SQLite بس مستضافة). الكود نفسه بيشتغل محلياً بملف وبالإنتاج بـ`libsql://`. الـmigrations بتنطبق لحالها بكل deploy (`scripts/db-deploy.mjs`).
- **الصور:** Vercel Blob من نوع **Private**. بتنخدم فقط من خلال `/api/uploads/:id` بعد التأكد إنها لصاحبها.

## الخطوات
1. **Turso:** سجّل بـ turso.tech ← أنشئ قاعدة بيانات ← من صفحتها خذ **URL** (`libsql://…`) وأنشئ **Token**.
2. **Vercel:** سجّل بـ vercel.com. من هالمجلد:
   ```bash
   npx vercel login
   npx vercel link
   ```
3. **Blob:** بلوحة Vercel ← مشروعك ← Storage ← Create ← **Blob** ← اختار **Private** ← Connect to project (بيضيف `BLOB_READ_WRITE_TOKEN` لحاله).
4. **المتغيرات** (Project ← Settings ← Environment Variables، للـProduction):

| المتغير | القيمة |
|---|---|
| `DATABASE_URL` | `libsql://…` من Turso |
| `DATABASE_AUTH_TOKEN` | التوكن من Turso |
| `BETTER_AUTH_SECRET` | سلسلة عشوائية 32+ حرف (غير اللي عندك محلياً): `npx @better-auth/cli secret` |
| `BETTER_AUTH_URL` | رابط الموقع النهائي `https://…` |
| `TRUSTED_ORIGINS` | نفس الرابط (وأي دومين ثاني) |
| `AI_PROVIDER` / `AI_API_KEY` (+ `AI_MODEL`…) | مثل ملف `.env` المحلي. حدود Groq المجانية صغيرة: بدك خطة مدفوعة قبل الإطلاق |
| `SCHEDULER` | `off` (الـticker المدمج ما بيشتغل على serverless) |
| `CRON_SECRET` | سلسلة عشوائية 16+ حرف |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | `npm run push:keys` مرة وحدة (لإشعارات الموبايل) |
| `ADMIN_EMAILS` | إيميلك |
| `PAYMENT_URL` / `PAYMENT_CONTACT` | موقع الدفع وواتساب/تواصل |

5. **انشر:**
   ```bash
   npx vercel --prod
   ```
   الـbuild بيشغّل الـmigrations على Turso، وبعدها `next build`.
6. **اختبر:** افتح الرابط، سجّل حساب، ابعت رسالة وصورة. افتح `/admin` بإيميل الأدمن.
7. **ثبّته كتطبيق:** من Chrome/Edge أيقونة التثبيت بشريط العنوان (بتشتغل على https).

## الإشعارات والتذكيرات المجدولة
التذكيرات والمتابعات بتنبعت من `/api/cron/tick` (بحاجة استدعاء كل دقيقة تقريباً):
- **Vercel Pro:** ضيف `vercel.json`:
  ```json
  { "crons": [{ "path": "/api/cron/tick", "schedule": "* * * * *" }] }
  ```
  (Vercel بيبعت `Authorization: Bearer $CRON_SECRET` لحاله.)
- **خطة Hobby المجانية:** الـcron عندها مرة باليوم بس. استعمل خدمة مجانية مثل cron-job.org: طلب `GET https://موقعك/api/cron/tick` كل دقيقة مع هيدر `Authorization: Bearer <CRON_SECRET>`.

## قبل ما تفتح للناس
- حدّ الرسائل للضيف وحدود المعدّل (rate limits) بالذاكرة داخل كل instance: على Vercel بتصير أضعف (كل instance له عدّاده). للجدية استعمل Upstash Redis لاحقاً.
- بيانات التطوير المحلية (`dev.db`) ما بتنتقل. قاعدة Turso بتبدأ فاضية.
- حذف حساب من `/admin` بيحذف سجلاته، بس صور Blob الخاصة فيه بتضل (مسح يدوي).
- حدّث حدود الخطة من `/admin/settings` بعد ما تعرف تكلفة الـAI الفعلية.
