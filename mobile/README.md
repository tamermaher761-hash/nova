# NOVA على التلفون (يشتغل بالخلفية)

تطبيق NOVA على التلفون هو نفس موقعك داخل غلاف أصلي (Capacitor). الغلاف بيضيف شغلتين المتصفح ما بيقدر عليهم:

- **تتبّع الموقع والحركة بالخلفية** حتى والشاشة مطفية (خدمة بإشعار دائم صغير).
- **عدّاد الخطوات من التلفون نفسه**: عدّاد الأجهزة بيعدّ الخطوات طول الوقت، حتى لما NOVA مسكّر. التطبيق بيقرأه وبيحسب الفرق.

الكود هون بيقرأ نفس واجهة `/api/activity` اللي بالموقع، وما في سيرفر ثاني.

## قبل ما تبدأ: لازم NOVA يكون على رابط https

التلفون ما بيوصل لـ `localhost` تاع الكمبيوتر، والحساسات والموقع بدهم https. اختار واحدة:

1. **نشر** (الأفضل): Vercel أو VPS أو أي استضافة Node. بتحتاج قاعدة بيانات تبقى (SQLite على قرص ثابت أو تحويل لـ Postgres).
2. **نفق مؤقت للتجربة**: `cloudflared tunnel --url http://localhost:3000` بيعطيك رابط `https://….trycloudflare.com` (بيتغيّر كل مرة).

وبالـ `.env` تاع NOVA ضيف الرابط (وإلا تسجيل الدخول بيرفض):

```
BETTER_AUTH_URL="https://nova.example.com"
TRUSTED_ORIGINS="https://nova.example.com"
```

## أندرويد

بدك: [Android Studio](https://developer.android.com/studio) (فيه JDK 21 والـ SDK).

```bash
cd mobile
npm install
CAP_SERVER_URL=https://nova.example.com npx cap sync android
npx cap open android
```

وبـ Android Studio: وصّل التلفون (تفعيل USB debugging) ← زر ▶ Run. أو `Build ▸ Build APK(s)` وانقل الـ APK للتلفون.

بأول تشغيل:
1. سجّل دخول.
2. الإعدادات ← «مشاركة موقعي» ← «تتبّع الحركة والخطوات». بيطلب: الموقع، الإشعارات، «النشاط البدني». **اقبل الكل**، والموقع على «أثناء استخدام التطبيق» كافي.
3. **مهم:** إعدادات التلفون ← التطبيقات ← NOVA ← البطارية ← «بدون قيود». هواوي وشاومي وسامسونج بيقتلوا التطبيقات بالخلفية غير هيك.

## آيفون

بدك Mac مع Xcode وحساب Apple Developer (مجاني للتجربة 7 أيام، أو 99$/سنة).

```bash
cd mobile
npm install
CAP_SERVER_URL=https://nova.example.com npx cap sync ios
npx cap open ios
```

وبـ Xcode: اختار Team بـ Signing & Capabilities، وأضف Capability **Background Modes ▸ Location updates**، وشغّل على التلفون. وافق على الموقع «Always» وعلى «Motion & Fitness».

## شو بيصير بالخلفية

| | أندرويد | آيفون |
|---|---|---|
| الموقع والسرعة (ماشي / سيارة) | خدمة بالمقدمة، إشعار دائم | Background Location (الشريط الأزرق) |
| الخطوات | عدّاد الأجهزة، الفرق بين قراءتين | CMPedometer، أي فترة بالضبط (آخر 7 أيام) |
| لما التطبيق مسكّر | الخطوات بتنحسب لما تفتحه (ما بتضيع) | نفس الشي |

الساعات اللي كان فيها التطبيق مسكّر بتنحفظ كـ«خطوات بس» (بدون ما نعرف كنت ماشي أو بالسيارة)، فإجمالي الخطوات صحيح، والدقائق بتبقى بس للوقت اللي انقاس.

## ملفات مهمة

- `capacitor.config.ts`: الرابط وإعدادات الغلاف.
- `android/app/src/main/java/app/nova/assistant/NovaMotionPlugin.java` + `MainActivity.java`: قراءة عدّاد الخطوات.
- `ios/App/App/AppDelegate.swift` (آخر الملف): نفس الشي لآيفون.
- `../src/components/companion/motion-tracker.tsx`: منطق التتبّع (متصفح وتطبيق).

## ملاحظة

الكود الأصلي (Java/Swift) ما انبنى ولا انجرّب على جهاز، لأنو بدو Android Studio / Xcode. لو طلع خطأ بالبناء ابعتلي نصه.
