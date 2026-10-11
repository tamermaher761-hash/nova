# Oplex — Proactive Personal AI Assistant

مساعد شخصي يفهم كلامك، ينظّم أحداثك ومهامك، ويتابع معك من تلقاء نفسه.

📐 التصميم الكامل: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Requirements
- Node.js 22.12+ (`node -v`)
- Database: SQLite file (`dev.db`) — nothing to install. PostgreSQL comes later.

## Setup
```bash
copy .env.example .env        # (macOS/Linux: cp)
npm install                   # also runs `prisma generate`
npm run db:migrate            # apply migrations
npm run db:seed               # optional demo user
npm run dev                   # http://localhost:3000  →  /api/health
```

## Scripts
| Script | What |
|---|---|
| `dev` / `build` / `start` | Next.js |
| `typecheck` / `lint` / `test` | quality gates — run before every commit |
| `db:migrate` | create/apply a migration (`prisma migrate dev`) |
| `db:studio` | browse data |

## Phone notifications (PWA + Web Push)

1. `npm run push:keys` once (adds VAPID keys to `.env`), then restart.
2. Settings → «الإشعارات على هالجهاز» → enable → you get a test notification.
3. Push needs **https** (or `localhost`). To try it on your phone before deploying:
   `npx cloudflared tunnel --url http://localhost:3000`, put the printed https URL in
   `TRUSTED_ORIGINS` in `.env`, restart, open that URL on the phone.
   On iPhone: Safari → Share → «Add to Home Screen», then enable notifications inside the installed app.

## Status
- [x] 0.1 Project setup, schema, time utils, health check
- [x] 0.2 Auth (Better Auth, email/password) — sign-up/in/out, protected /dashboard, rate limiting, timezone from browser
- [x] 0.3 App shell (bottom nav on mobile, sidebar on desktop) + Settings (timezone, quiet hours, briefing, notification budget, confirmation mode) + Activity log
- [x] 1.1 Tasks — service (user-isolated, derived OVERDUE, soft delete + undo, activity log), REST API `/api/tasks`, UI (quick add, today/upcoming/all/completed, edit sheet), 23 tests
- [x] 1.2 Events service (tz-aware, duplicates, scheduleVersion) + AI chat agent (tools for events & tasks, confirmation cards, history in DB)
- [x] 1.3 Proactive follow-ups (planner + state machine + dispatcher, quiet hours, daily budget, coalescing, retries), reminders, multiple chats, in-app + browser notifications
- [x] 2.1 Smarter AI (reasoning, multi-intent, examples), long-term Memory with consent + Memory page, free-time finder, "What should I do now?" + Focus sessions, daily briefing
- [x] 2.2 Calendar (day/week/month, time grid, overlaps, now-line) — drag & drop later
- [x] 2.3 Goals (milestones → tasks, progress ring, AI coaching) + self-checking agent + smooth UI
- [x] 3.1 PWA (installable, icons, shortcuts) + Web Push (VAPID, service worker, per-device subscriptions, test button)
- [x] 4.0 Oplex as a general AI companion: answers anything (Markdown, code, tables), personality & emotional intelligence, live web search (Groq gpt-oss), weather, opt-in location, auto-memory, writing-style learning, rolling long-term summary, search across all past chats
- [ ] 3.2 Weekly review + recurring events/tasks
