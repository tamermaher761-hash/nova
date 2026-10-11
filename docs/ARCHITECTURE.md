# Oplex — Architecture & Plan

> Proactive Personal AI Assistant. هذا المستند هو المرجع التقني للمشروع. أي قرار كبير يتغير → نحدّث هذا الملف.
> آخر تحديث: 2026-10-07
>
> **قرار حالي:** قاعدة البيانات **SQLite** (ملف `dev.db`) للتطوير — بدون أي تثبيت. الانتقال لـPostgreSQL لاحقًا = تغيير `provider` بالـschema + تبديل الـadapter بملف `src/server/db/client.ts` فقط. الـschema مكتوبة بحيث تكون portable (Json بدل arrays، بدون native types).

---

## A. Product Overview

Oplex مساعد شخصي يفهم الكلام الطبيعي (عربي/إنجليزي)، يحوّله إلى بيانات منظمة (Events, Tasks, Reminders, Goals, Notes, Memory)، ثم **يتابع من تلقاء نفسه** في الوقت المناسب.

الفرق الجوهري عن أي Chatbot:

```
User → Agent → Understand intent → Tools (validated) → Database
                                         ↓
                              Follow-up Planner → FollowUp rows
                                         ↓  (time passes)
                              Scheduler/Worker → Notification + SYSTEM message
                                         ↓
                              User replies → Agent knows the context → updates data
```

ثلاث قواعد لا نكسرها:
1. **الـAI لا يلمس الـDB.** يستدعي Tools، والـTools تستدعي نفس Services التي تستخدمها الواجهة.
2. **الـAI لا يحسب UTC.** يعطي تاريخ/وقت محلي، والسيرفر يحوّل حسب timezone المستخدم.
3. **لا Action حساس بدون تأكيد من المستخدم** (عبر زر في الواجهة، وليس عبر "نعم" يفسرها الموديل لوحده).

---

## B. Feature List

### MVP (هدفه: أستخدم Oplex يوميًا)
| Area | Features |
|---|---|
| Foundation | Auth (email/password), user timezone + preferences, layout mobile-first, Activity log |
| Tasks | CRUD، priority، due date، estimated duration، status (OVERDUE مشتق) |
| Events | CRUD، all-day، priority/status، List + Week view بسيط |
| Reminders | "ذكرني بعد أسبوع…" |
| AI Chat | Agent + Tool calling (create/update/search/get_today/get_week)، streaming، Confirmation cards |
| Proactive | Follow-up planner + scheduler worker + state machine + quiet hours + anti-spam budget |
| Notifications | In-app (bell + inbox) + Web Push |
| Memory | Opt-in memory (propose → user confirms)، صفحة Memory (view/edit/delete) |
| Dashboard | Today overview، upcoming، pending tasks، recent activity |

### Phase 2
- Calendar كامل: Day/Week/Month + Drag & Drop + Recurring events (RRULE)
- Notes + Unified Search (events/tasks/notes/memories/conversations)
- Daily Briefing + **What should I do now?** + Focus Sessions
- Goals → Milestones → Tasks (AI breakdown) + progress
- PWA (installable, offline shell)
- Email notifications (Resend)
- Weekly Review (أرقام حقيقية فقط)

### Advanced
- AI Insights مبنية على Activity (أفضل أوقات الإنجاز، أنماط التأجيل)
- Semantic memory/search (pgvector embeddings)
- Voice input
- Google Calendar sync
- Channels إضافية (Telegram / WhatsApp)
- Gamification (XP, streaks) — اختياري وخفيف

---

## C. System Architecture

```
┌──────────────────────── Next.js app (Vercel) ────────────────────────┐
│  UI (React Server Components + client islands, Tailwind, PWA)       │
│        │ Server Actions / Route Handlers (/api/*)                    │
│        ▼                                                             │
│  ┌──────────── src/server (pure TS, no React) ─────────────────────┐ │
│  │ auth  → session → userId (never from the client body)           │ │
│  │ services/  events, tasks, reminders, memory, …  (business logic)│ │
│  │ ai/        agent loop, tool registry, prompts, context builder  │ │
│  │ followups/ planner (what to schedule) + state machine           │ │
│  │ notifications/ channels (in-app, web-push, email) + policy      │ │
│  └──────────────────────────┬──────────────────────────────────────┘ │
└─────────────────────────────┼────────────────────────────────────────┘
                              │ Prisma (adapter-pg)
                       ┌──────▼───────┐
                       │  PostgreSQL  │  ← single source of truth, incl. the job queue
                       └──────▲───────┘
                              │ SELECT … FOR UPDATE SKIP LOCKED
┌─────────────────────────────┴───────── Worker (Railway / Fly) ────────┐
│  src/worker/index.ts — long-running Node process, same codebase        │
│  every 30s: claim due FollowUps → render → NotificationService → mark  │
│  every 5m:  NO_RESPONSE timeouts, OVERDUE sweeps, daily-briefing fan-out│
└────────────────────────────────────────────────────────────────────────┘
              LLM API (tool calling) ← called only from src/server/ai
```

**لماذا Worker منفصل وليس Vercel Cron فقط؟** Vercel Cron محدود (والخطة المجانية مرة يوميًا)، والـserverless functions لها timeout. Worker دائم يعطينا دقة دقيقة، retries، و leases. الـWorker يستخدم **نفس** services (نفس الريبو) — لا تكرار للمنطق.

**لماذا Postgres كـqueue بدل Redis/BullMQ؟** أقل infrastructure، transactional مع البيانات (إنشاء Event + FollowUps في نفس الـtransaction)، و `SKIP LOCKED` كافي جدًا لحجم مستخدمين شخصي/جامعي. إذا كبرنا: ننتقل لـpg-boss أو Inngest بدون تغيير الـplanner.

> مع SQLite (الآن): نفس الفكرة، لكن الـclaim يصير `UPDATE … WHERE id = ? AND status = 'PENDING'` (atomic، worker واحد). `SKIP LOCKED` يدخل لما ننتقل لـPostgres.

### Tech Stack (والسبب)
| Layer | Choice | Why |
|---|---|---|
| Framework | Next.js 16 (App Router) + TypeScript | Full-stack واحد، Server Actions، RSC |
| UI | Tailwind v4 + shadcn/ui + lucide | سريع، minimal، accessible |
| DB | SQLite الآن → PostgreSQL لاحقًا | بداية بدون setup؛ Postgres للـproduction (FTS، pgvector، concurrency) |
| ORM | Prisma 7 (adapter-pg) | تعرفه، migrations واضحة، type-safe |
| Auth | Better Auth (email/password) | self-hosted، بياناتك في DB تبعك، rate-limit مدمج |
| AI | Vercel AI SDK + LLM مع tool calling | provider-agnostic، streaming، tools بـzod |
| Validation | Zod 4 | نفس الـschema للـAPI وللـAI tools |
| Time | Luxon (+ rrule لاحقًا) | IANA timezones، DST، Arabic-friendly formatting |
| Jobs | Postgres queue + Node worker | انظر أعلاه |
| Push | Web Push (VAPID, `web-push`) | مجاني، يعمل على Android + iOS (PWA مثبت) |
| Email | Resend (Phase 2) | بسيط |
| Deploy | Vercel (app) + Railway (worker) + Neon (Postgres) | أو كل شيء على Railway |

---

## D. Database Schema

الملف الكامل: [`prisma/schema.prisma`](../prisma/schema.prisma).

```
User 1─1 UserPreference
User 1─* Session, Account                         (Better Auth)
User 1─* Conversation 1─* Message
User 1─* Event ─┐ (self: parent ↔ overrides for recurring)
User 1─* Task ──┤─ Goal 1─* GoalMilestone 1─* Task
User 1─* Reminder ─→ (optional) Event | Task
User 1─* FollowUp ─→ (optional) Event | Task | Reminder
FollowUp 1─* Notification
FollowUp 1─* Message           (the proactive message + replies context)
User 1─* Memory ─→ (optional) source Message
User 1─* Note, Activity, PendingAction, PushSubscription, FocusSession
```

### لماذا كل Relation؟
| Relation | السبب |
|---|---|
| `userId` على **كل** جدول (حتى GoalMilestone) | User isolation بفلتر واحد بدون joins، وسهل نعمل audit: أي query بدون userId = bug |
| User → UserPreference (1:1) | "Profile" + settings (timezone, quiet hours, budget). جدول منفصل حتى لا نلمس جدول Better Auth |
| Conversation → Message | short-term context، و `summary` يضغط المحادثات الطويلة |
| Message → FollowUp | لما Oplex يرسل "هل الموعد قائم؟" نعرف أي follow-up تنتظر رد. هذا ما يجعل "تغير صار الساعة 4" مفهومة |
| Event self-relation | recurring: الحدث الأساسي فيه `rrule`، والاستثناءات (occurrence معدّلة) صفوف تشير للأب |
| Event.scheduleVersion ↔ FollowUp.sourceVersion | أي تغيير للوقت يرفع الـversion → follow-ups القديمة تُلغى بأمان حتى لو كانت قيد المعالجة |
| Reminder → FollowUp | Reminder = نية المستخدم ("ذكرني")؛ FollowUp = تنفيذ النظام. فصلهم يسمح بـrecurring reminders و retries |
| FollowUp → Notification (1:*) | follow-up واحد قد يُرسل على أكثر من channel وقد يُعاد. كل محاولة سجل |
| Goal → Milestone → Task | Goal progress يُحسب من الـmilestones والـtasks الفعلية |
| Memory → source Message | الشفافية: "لماذا تذكرت هذا؟ ومتى؟" |
| PendingAction | تأكيد آمن: الـtool call المُتحقق منه يُخزن، ويُنفذ فقط عند ضغط Confirm |
| Activity (append-only) | Timeline + المصدر الوحيد للـWeekly Review و Insights (لا اختراع بيانات) |

### قرارات مهمة
- **كل الأوقات `timestamptz` UTC**، و `UserPreference.timezone` + `Event.timezone` (مطلوب للـrecurring و DST).
- **OVERDUE غير مخزّن** — مشتق من `dueAt < now`، فلا يحتاج job لتحديثه ولا يصير out-of-sync.
- **Soft delete** للـEvent/Task/Goal/Note (undo + activity history).
- `FollowUp.dedupeKey @unique` = idempotency: إعادة تشغيل الـplanner لا تنشئ تكرار.

---

## E. AI Agent Architecture

```
POST /api/chat  (auth → userId, rate limit)
  │
  ├─ 1. Context builder
  │     • system prompt: who Oplex is, rules, language
  │     • NOW: "2026-10-07 (Wednesday) 18:04, Asia/Amman"  ← computed server-side
  │     • awaiting follow-ups (SENT + expectsResponse) for this user
  │     • relevant ACTIVE memories (keyword search MVP → pgvector later)
  │     • last N messages + conversation.summary
  │
  ├─ 2. LLM call with tools (streamText, maxSteps ≈ 6)
  │
  ├─ 3. Tool executor  (for every tool call)
  │     • zod-validate args  → on error: return error to the model, it retries/asks
  │     • inject userId from session (tools have NO userId param)
  │     • resolve local date/time → UTC via src/lib/time (ambiguity → returned to model)
  │     • risk policy:  SAFE → execute | CONFIRM → create PendingAction, return "awaiting_confirmation"
  │     • call service → service writes Activity + (re)plans FollowUps in one transaction
  │
  └─ 4. Persist messages (USER / ASSISTANT / TOOL parts) and stream to UI
```

### Tool registry
كل tool = `{ name, description, inputSchema (zod), risk, execute(ctx, args) }` في `src/server/ai/tools/*`.

| Group | Tools | Risk |
|---|---|---|
| Events | `create_event`, `update_event`, `get_event`, `search_events`, `get_upcoming_events` | SAFE (update بتغيير كبير → CONFIRM) |
| | `delete_event` | CONFIRM |
| Tasks | `create_task`, `update_task`, `complete_task`, `search_tasks` | SAFE |
| | `delete_task` | CONFIRM |
| Reminders | `create_reminder`, `update_reminder` / `delete_reminder` | SAFE / CONFIRM |
| Overview | `get_today`, `get_week`, `find_free_slots`, `suggest_next_action` | READ |
| Goals | `create_goal` (+milestones), `update_goal` | CONFIRM للـbreakdown الكامل |
| Notes | `create_note`, `search_notes` | SAFE |
| Memory | `propose_memory` → PROPOSED (UI يسأل) ، `search_memory` ، `delete_memory` | CONFIRM / READ / CONFIRM |
| Follow-ups | `resolve_follow_up(id, outcome)` | SAFE |

**شكل الوقت في الـtools** (الموديل لا يرسل ISO UTC أبدًا):
```ts
when: { date: "2026-10-11", time: "14:00" }        // or
when: { weekday: "sunday", time: "14:00" }          // server resolves; ambiguous → asks
```

**Ambiguity:** إذا `resolveWeekday` رجّع `ambiguous`، الـtool يرجع `{ needs_clarification, candidates }` والموديل يسأل: "تقصد الأحد هذا (11/10) أو اللي بعده؟".

**Duplicate detection:** `create_event` يبحث عن حدث بنفس اليوم ±2h وعنوان مشابه → يرجع `possible_duplicate` بدل الإنشاء.

**AI failure:** timeout/5xx → retry مرة مع backoff؛ إذا فشل: رسالة واضحة + لا شيء يتغير في الـDB (الـtools transactional). الواجهة تبقى قابلة للاستخدام بدون AI (CRUD يدوي كامل).

---

## F. Proactive Follow-up Architecture

### 1) كيف يعرف النظام أنه لازم يرسل بعد 3 أيام؟
**لا يوجد timer في الذاكرة.** عند إنشاء/تعديل Event، `FollowUpPlanner` يكتب صفوف `FollowUp` في الـDB **بنفس الـtransaction**:

```
Event "Doctor" Sun 2026-10-11 14:00 Asia/Amman  (= 11:00Z), created Wed 07 Oct
Preferences: confirmation 3d, reminders [1d, 2h], quiet 23:00–08:00

planner → 
  CONFIRMATION  scheduledAt = start − 3d = Thu 08 Oct 14:00 local   expectsResponse
  REMINDER      scheduledAt = start − 1d = Sat 10 Oct 14:00 local
  PRE_EVENT     scheduledAt = start − 2h = Sun 11 Oct 12:00 local
```
قواعد الـplanner:
- إذا الوقت المحسوب في الماضي → لا يُنشأ (أو يُدمج: حدث بعد يومين → لا confirmation).
- إذا وقع في quiet hours → `shiftOutOfQuietHours` (لكن قبل الحدث دائمًا، وإلا يُلغى).
- `notAfter` = بداية الحدث (لا قيمة لتذكير بعد الموعد).
- `dedupeKey = event:{id}:v{version}:{kind}:{offset}`.

الـWorker كل 30 ثانية:
```sql
UPDATE follow_up SET status='PROCESSING', "lockedAt"=now(), "lockedBy"=$worker
WHERE id IN (
  SELECT id FROM follow_up
  WHERE status='PENDING' AND "scheduledAt" <= now()
  ORDER BY "scheduledAt" LIMIT 50
  FOR UPDATE SKIP LOCKED)
RETURNING *;
```
لكل صف: تحقق أن المصدر ما زال صالحًا (`event.scheduleVersion == sourceVersion`، غير محذوف، غير ملغى) → تحقق من الـbudget → أرسل → `SENT`.
صفوف `PROCESSING` عالقة > 5 دقائق (worker crashed) ترجع `PENDING`.

### 2) State machine
```
            ┌────────── CANCELLED (event changed/deleted, version mismatch)
            │
PENDING ──► PROCESSING ──► SENT ──(reply)──► USER_RESPONDED ──► RESOLVED
   ▲            │            │
   │            │            └─(responseDeadline passed)─► NO_RESPONSE
   │            │                                             │
   │            └─(delivery error, attempts<max)──────────────┤
   └──────────────────── retry (attempts < maxAttempts, before notAfter)
                                                              │
                                     EXPIRED (past notAfter) ◄┘   FAILED (max attempts)
```
- `SENT` بدون `expectsResponse` (تذكير عادي) → `RESOLVED` مباشرة.
- **NO_RESPONSE** على CONFIRMATION: retry **مرة واحدة** بعد ~12h (أو مدمج مع تذكير اليوم السابق: "ولسا ما أكدت…") — لا إعادة ثالثة.
- التحولات المسموحة معرفة في `transition(from, to)` واحدة، وأي تحول غير قانوني = exception (وتستها unit tests).

### 3) ربط الرد بالـfollow-up
عند الإرسال: ننشئ `Message(role=SYSTEM, followUpId)` في آخر conversation + Notification.
لما المستخدم يكتب "تغير، صار الساعة 4": الـcontext builder يضع
`awaiting_followups: [{id, kind: CONFIRMATION, event: "Doctor", start: Sun 14:00}]`
→ الموديل يستدعي `update_event(id, {time:"16:00"})` + `resolve_follow_up(id, "rescheduled")`
→ service يرفع `scheduleVersion` → الـfollow-ups القديمة `CANCELLED` والجديدة تُخطط من جديد → الرد "✅ تم تعديل الموعد إلى الأحد 4:00 PM".

### 4) Anti-spam (NotificationPolicy)
قبل أي إرسال proactive:
1. القناة مفعلة؟ 2. quiet hours؟ (→ تأجيل وليس إسقاط) 3. `maxProactivePerDay` 4. `minMinutesBetweenProactive` (→ دمج/تأجيل)
5. **Coalescing**: أكثر من follow-up مستحق لنفس المستخدم خلال 10 دقائق → رسالة واحدة مجمعة.
6. أولوية: PRE_EVENT > CONFIRMATION > REMINDER > TASK_DUE. الأقل أولوية يُؤجل أو يُدمج في الـDaily Briefing.

---

## G. Folder Structure

```
nova/
├─ docs/                     ARCHITECTURE.md, decisions (ADRs)
├─ prisma/                   schema.prisma, migrations/, seed.ts
├─ public/                   icons, manifest, sw.js (PWA)
├─ src/
│  ├─ app/                   ── routes only (thin) ──
│  │  ├─ (auth)/             sign-in, sign-up
│  │  ├─ (app)/              authenticated shell: layout with nav
│  │  │  ├─ dashboard/  chat/  calendar/  tasks/  goals/
│  │  │  ├─ notes/  memory/  activity/  settings/
│  │  └─ api/                health, auth/[...all], chat, push, cron
│  ├─ components/
│  │  ├─ ui/                 shadcn primitives
│  │  └─ <feature>/          event-form, task-list, chat-thread, …
│  ├─ server/                ── server-only, framework-light ──
│  │  ├─ db/                 prisma client
│  │  ├─ auth/               better-auth config, requireUser()
│  │  ├─ services/           event.service.ts, task.service.ts, … (+ *.test.ts)
│  │  ├─ ai/                 agent.ts, context.ts, prompts/, tools/<group>.ts, registry.ts
│  │  ├─ followups/          planner.ts, state-machine.ts, dispatcher.ts
│  │  ├─ notifications/      policy.ts, channels/{in-app,web-push,email}.ts
│  │  └─ activity/           log.ts
│  ├─ worker/                index.ts (loop), jobs/*.ts
│  ├─ lib/                   time/, validation/ (zod schemas shared UI↔API↔AI), utils
│  └─ generated/prisma/      (gitignored)
└─ .env.example
```
القاعدة: `app/` رقيق ويستدعي `server/services`. الـservices لا تعرف شيء عن React ولا عن الـAI. الـAI tools مجرد adapters فوق الـservices.

---

## H. Development Roadmap

كل خطوة تنتهي بـ: typecheck + lint + tests + تشغيل يدوي ✅ قبل التالية.

| # | Step | Done when |
|---|---|---|
| **0.1** | Project setup + Prisma schema + time utils + health check | `npm run db:migrate` ينجح، `/api/health` = ok، 7 tests pass |
| 0.2 | Better Auth (email/password) + `requireUser()` + preferences on sign-up (timezone from browser) | تسجيل/دخول/خروج، صفحات محمية server-side |
| 0.3 | App shell mobile-first (bottom nav موبايل / sidebar ديسكتوب) + settings (timezone, quiet hours) | |
| 1.1 | Activity logger + Task service + API + UI | CRUD كامل، OVERDUE مشتق، tests للـisolation |
| 1.2 | Event service + UI (list + week) | |
| 1.3 | Reminders | |
| 2.1 | AI agent skeleton + chat UI (streaming) + tools: create/search/get_today | "بكرا لازم أشتري هدية لأمي" → Task |
| 2.2 | update tools + PendingAction confirmations + ambiguity handling | "غير موعد الجمعة للساعة 12" |
| 3.1 | FollowUp planner + state machine (unit-tested) | |
| 3.2 | Worker + in-app notifications + SYSTEM messages + reply linking | السيناريو الكامل للدكتور يعمل |
| 3.3 | Web Push + NotificationPolicy (quiet hours, budget, coalescing) | |
| 4 | Memory (propose/confirm/page) + Dashboard today | **MVP ✅ — أبدأ أستخدمه يوميًا** |
| 5+ | Calendar DnD/recurring → Notes/Search → Briefing/"What now?" → Goals → Weekly Review → PWA → Email | |

---

## I. Step 0.1 — what was built

- Next.js 16 + TS + Tailwind 4 (App Router, `src/`), RTL Arabic layout، system fonts (تغطية عربية بدون network).
- Prisma 7 schema كامل (كل الجداول أعلاه) + `prisma.config.ts` + adapter-pg.
- `src/lib/env.ts` — validation للـenv عند الإقلاع.
- `src/server/db/client.ts` — Prisma singleton (server-only).
- `src/lib/time` — `localToUtc`, `resolveWeekday`, quiet hours + 7 tests.
- `/api/health` — يتحقق من الاتصال بالـDB.
- قاعدة البيانات SQLite عبر `@prisma/adapter-better-sqlite3`.
