# Security, links and video

## The shield (`src/server/security/`)

| Piece | What it does | Where |
| --- | --- | --- |
| Headers | A strict content policy (nothing loads from another site, no framing, no plugins), `nosniff`, HSTS in production, a locked-down permissions policy | `headers.ts` → `next.config.ts` |
| Origin check | A `POST/PUT/PATCH/DELETE` to `/api/*` that comes from another website is refused (403 `BAD_ORIGIN`). `/api/auth` has Better Auth's own check, `/api/cron` is called by machines | `origin.ts` → `src/proxy.ts` |
| Throttle | «At most N of this per window», counted in the **database** (`throttle` table), so it holds when a serverless host runs many instances. The older in-memory limiter (`rate-limit.ts`) stays as a cheap second layer | `shield.ts` |
| Account lock | 8 wrong passwords for one account in 15 minutes → locked for the rest of the window, whoever is guessing | `src/app/api/auth/[...all]/route.ts` |
| Blocked addresses | By hand from `/admin/security`, or automatically for an hour when one address piles up 40 stops in 10 minutes. Checked on sign-in/up, chat, guest chat, uploads, payment requests, transcription | `shield.ts` (`guard`) |
| Events | Everything the shield stops is written to `security_event` (30 days) and shown in `/admin/security` | `shield.ts`, `src/server/admin/security.ts` |

Rules of the design:

* **Fails open.** If the database hiccups the shield lets people through; it never locks everyone out of their own app.
* **Never blocks the local machine** (`127.0.0.1`, `::1`, unknown) — so there is nothing to lock yourself out of while developing. For the same reason the per-address throttle does nothing locally; the per-account lock still does.
* The address comes from `x-real-ip` / `x-forwarded-for`, which Vercel sets itself. Behind another proxy, make sure it overwrites them.

### Known limits

* The content policy keeps `'unsafe-inline'` for scripts, because Next.js writes small inline scripts. Moving to nonces would make every page dynamic.
* The Origin check can't write events (the proxy has no database), so refused cross-site requests are not counted on the security page.
* Better Auth's own rate limit is still in memory. The shield's sign-in throttle and account lock are in the database and are the ones to rely on.

## Links — `check_link`

When a message contains a link the AI gets the `check_link` tool (switched on by the tool router, off by the admin toggle in **Settings → الروابط**). It returns where the link really leads, warning signs, and the page's readable text.

**Opening a link is the dangerous part**, so `safe-fetch.ts` does it carefully:

* only `http/https`, only ports 80 / 443 / 8080 / 8443, no `user:pass@`;
* the host is resolved by our own lookup and **every address must be public** — checked when the connection is made, so a name that answers differently the second time (DNS rebinding) is still refused; literal IPs (including `2130706433`, `0x7f.1`, `::ffff:127.0.0.1`, `169.254.169.254`) are checked up front;
* redirects are followed by hand (max 5), each hop checked again;
* the answer is cut at 700 KB (also after decompression) and everything has a 10 s deadline;
* only text pages are read; downloads are reported, not fetched.

**Judging** (`links.ts`, no network needed): http, bare IPs, punycode look-alikes, shorteners, risky endings, brand imitation (`paypa1-secure-login.xyz`), `@` tricks, program/installer files, long redirect chains, invalid certificates. Optional: `SAFE_BROWSING_API_KEY` adds Google's list. The verdict is `safe | caution | danger` and always says that «safe» means *no warning signs found*, never a guarantee.

**Prompt injection.** Page text comes back marked as untrusted data. It is scanned for text addressed to an AI («ignore previous instructions»…); if found, the report says so and the verdict is raised. The tool's note tells the model never to follow instructions found in a page. A dangerous address is not even read.

Every dangerous link and every attempt to open an internal address is written to the security page.

## Video

Nothing of the video is uploaded. In the browser (`src/components/chat/video.ts`):

* **Frames** — 1 to 8, evenly spread over the video, JPEG, max 1280 px. They are uploaded like photos and read by the vision model with their timestamps. The number is limited by the plan's photos-per-message (free: 3).
* **Sound** — if the file is ≤ 100 MB and ≤ 20 min, the first 6 minutes of audio are decoded, resampled to 16 kHz mono and cut into 90-second WAV pieces (≈ 2.9 MB, under the 4.5 MB request limit of a serverless host). Silent pieces are skipped. Each piece goes to `/api/transcribe` (Whisper through the AI provider: Groq / OpenAI; Google / Anthropic have none → the video is seen, not heard). Known Whisper inventions on silence («Thank you for watching») are dropped.
* **Cost** — a video costs 2 credits plus 1 per frame (a photo costs 3). The server clamps frames to 8 and to the photos actually sent.
* **What the model gets** — the frames as a timeline (`[لقطة 0:12] …`), the spoken words as untrusted text, and a short VIDEO rule (tell the story over time, never invent what happened between frames, say you could not hear if there is no transcript). Later turns get the same as text; the photos are never re-sent.

Not supported: one video per message, no YouTube/URL videos (the link tool reads pages, not video), no sound for very long files.
