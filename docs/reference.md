# task-server: техническая справка

Краткий обзор и быстрый старт — в [README.md](../README.md). Ниже — продукт, API, конфигурация, схема данных, тесты и релиз.

A calendar-based task manager with accounts: **Node.js 22.18+**, **Express 5**, **MongoDB**, cookie sessions, recurring tasks, per-day counters, per-user time zones, an admin panel with day and weekly statistics, a calm zen UI, and an installable PWA with daily Web Push reminders on iOS. No build step — the backend is TypeScript that Node runs directly, and the frontend is vanilla ES modules served by the same server.

## Requirements

- Node.js >= 22.18 (type stripping is on by default; Docker uses 24)
- MongoDB 7 — either the Compose container below or your own instance

## Quick start (local dev)

```bash
npm install
cp .env.example .env          # then edit API_KEY
npm run mongo:up             # starts MongoDB on 127.0.0.1:27017
npm run dev                  # http://127.0.0.1:3000 (auto-restarts on change)
```

Open **http://127.0.0.1:3000** and register. **The first registered user becomes the admin**; everyone after that is a regular user. You pick a time zone at registration and can change it later in the profile.

## Docker profiles

The base `docker-compose.yml` keeps app and Mongo on the internal Docker network and publishes nothing. Two overrides select the environment.

### Dev

```bash
npm run dev:up       # Mongo on 127.0.0.1:27017
npm run dev          # app on the host, http://127.0.0.1:3000
```

Optional full-Docker check:

```bash
npm run dev:stack    # app + mongo on 127.0.0.1
curl -s http://127.0.0.1:3000/health
npm run dev:down     # stop the dev stack
```

Do not run `dev:stack` and `npm run dev` at the same time — both use port 3000.

### Prod (Caddy + TLS)

```bash
cp .env.production.example .env.production   # edit API_KEY and SITE_ADDRESS
npm run prod:config                            # validate compose config
npm run prod:up                                # app + mongo + caddy on 80/443
npm run prod:logs
npm run prod:down
```

Only Caddy publishes ports (80/443); the app and Mongo stay on the internal Docker network. Caddy requests a Let's Encrypt certificate for `SITE_ADDRESS` on the first start, so that name must already resolve to the server. Without a domain, a temporary `<ip>.nip.io` name works and is replaced later by editing one line.

`API_KEY` and `SITE_ADDRESS` are required in `.env.production`; the dev default `dev-key-change-me` is ignored there. The image contains the UI too, so the same URL serves both. Production runs at **https://habitude.ru** (`www` too) since 2026-12-03, with PWA/Web Push enabled. Mongo backups and external monitoring are not configured yet. Ops commands: [runbook.md](runbook.md).

## Web UI

| Path | Screen |
| --- | --- |
| `/login` | вход |
| `/register` | регистрация (пароль дважды) + выбор часового пояса |
| `/` | сегодняшний день |
| `/day/:date` | конкретный день (`YYYY-MM-DD`) |
| `/users/:id` | личный профиль и статистика (только свой id) |
| `/profile` | настройки: пароль, часовой пояс, выход |
| `/admin` | пользователи и статистика (только админ) |
| `/admin/users/:id` | профиль, метрики и календарь пользователя — read-only |

Behaviour:

- **Week strip** — seven days Monday–Sunday with a state dot (closed / open / empty), arrows for previous/next week and a «Сегодня» shortcut.
- **Month panel** — a centered chevron button switches between week and month (down to expand, up to collapse). Month replaces the week strip; arrows change month, one «Сегодня» stays in the active calendar, and selecting a day returns to the week view.
- **Day list** — tasks for the day. Every open/closed task has a thin progress line under the title: empty for a fresh single task, proportional for counters, full for a completed one. A completed task gets a filled seal check and a muted title; a counter row also shows «1 из 2» (or «2 из 2 · выполнено») under the line. Counter controls `−/+` sit in the action area; reaching the target closes the task and `−` reopens it. Task actions are ordered edit, skip, move, delete. A task note (if any) is shown under the progress line.
- **Skip** — the `→` icon marks the instance skipped; it no longer blocks the day from closing. On today/yesterday «Вернуть» removes the skip.
- **Create** — the add form is collapsed by default behind «Добавить задание»; title, target (1–10), repetition (once / daily / days of week / every N days / weekly goal), optional end date or number of repetitions, an optional «Напомнить в» time (`HH:MM`, empty = no reminder), an optional time of day (утро / день / вечер) and an optional note (up to 500 characters).
- **Templates** — five one-tap presets (читать 20 мин, вода 8 стаканов, зарядка, прогулка, медитация) prefill the title, target, repetition and time of day; the user can edit anything before saving.
- **Notes** — a series can carry a short note (up to 500 characters), shown under the title in one muted line and editable from the inline series editor.
- **Days of week** — a weekly task can run on any set of weekdays chosen as seven chips (default: the weekday of the current day). One selected day is stored as the legacy `weekly` rule, several as `weekly_days`; at least one day is required.
- **Time of day** — a series can be marked as утро / день / вечер. The day screen and the read-only admin day group tasks into those sections (empty ones are hidden); when no task has a time, the list stays flat.
- **Per-task reminders** — a series can carry a local reminder time. The worker materialises the user's day and sends one push per still-open task at that time (a closed or skipped occurrence is never reminded). The task row shows a small clock + time while the reminder is active. The daily summary remains a separate setting.
- **Weekly goals** — «раз в неделю» lives in its own block and does not affect the day's closure.
- **Day completed** — when every task is actually done, a hanko-style «день закрыт» seal stamps briefly over the page; skipped tasks do not trigger it.
- **Deleting tasks** — `×` on today or a future day asks whether to delete only that occurrence or the whole series from that date. Works for open, closed and skipped tasks; past days stay read-only.
- **Moving tasks** — open tasks on today/future days have a `↗` action. It opens an inline date field; only another today/future date is allowed. Moves one occurrence, not the series; the old day keeps a tombstone for recurring tasks.
- **Pull to refresh** — on touch devices pull down at the top of a screen to re-render the current route; a slim status strip shows «Потяните для обновления» before the threshold and a rotating spinner once ready / while refreshing (the status text stays for screen readers). The native browser gesture is suppressed so it does not reload the page twice.
- **Editing** — today and yesterday are editable until the end of today (user's time zone); older days are read-only. Yesterday also allows skip/unskip. Future days can be planned but not marked before they arrive. Deleting is available for today and future days only. The `✎` action opens an inline series editor (title, target, reminder time, time of day, note): open today/future occurrences follow the edit, closed and past ones keep their snapshots. The reminder time field accepts `H:MM`/`HH:MM` and is normalised; leaving it empty and saving turns the reminder off.
- **Profile** — `/users/:id` shows your role, time zone, registration date, statistics (day, streaks, weekly goals), milestones (streak and closed-day badges computed read-only, plus the next goal), a 12-week activity heatmap, a 30-day closed-task chart, weekly-goal history and 30-day per-task completion with current/best streaks. Only your own id is accessible; other ids redirect to your profile.
- **Settings** — `/profile` changes password, time zone and notifications: the daily push summary time, connecting this device and an iOS home-screen hint. Changing the zone affects future day boundaries only; past days keep their calendar dates.
- **Password visibility** — every password field has an eye toggle that reveals or hides what is typed; `aria-label`, `title` and `aria-pressed` reflect the current state.
- **Admin calendar** — the user card has a read-only week strip, day list grouped by time of day and weekly goals; `?date=YYYY-MM-DD` keeps the selected day in the URL.
- **Mobile** — 320–430 px: 44 px tap targets, 16 px form fields, two-row week strip, admin cards instead of the table, safe-area insets via `viewport-fit=cover`; the progress line keeps the full title width, and counter tasks put `−/+` under the title (actions stay on the right). Layout checks live in `test/e2e`.
- **PWA / push** — the app is installable on iOS 16.4+ (`manifest`, icons, service worker). In `/profile` the user can subscribe this device and pick a daily summary time; the worker sends one neutral reminder per local day. Delivery is verified on a real iPhone and Apple Watch (2026-12-12), while still best-effort and OS-dependent.

Registration asks for the password twice; a mismatch is caught in the UI before the request is sent. Every user has a personal dashboard at `/users/:id` (own id only); admin pages remain the read-only calendar view.

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017` | Inside Compose: `mongodb://mongo:27017` |
| `MONGODB_DB` | `tasks` | Database name |
| `API_KEY` | — (**required**) | Service credential for scripts/tests, sent as `x-api-key` |
| `REGISTRATION_OPEN` | `true` | Set `false` to close self-registration |
| `COOKIE_SECURE` | `false` | Set `true` behind HTTPS |
| `LOG_LEVEL` | `info` | `debug` \| `info` \| `warn` \| `error` |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | Force-exit deadline on SIGTERM |
| `NODE_ENV` | `development` | Informational only |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | — | Web Push keys; set all three or none. Generate once with `npx web-push generate-vapid-keys`; changing them invalidates every subscription. `VAPID_SUBJECT` is `mailto:` or `https://` |

## API

### Authentication

| Method | Path | Access | Notes |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | public | `{ username, password, timezone? }` → 201 + cookie; first user is admin |
| `POST` | `/api/auth/login` | public | 200 + cookie; 401 generic, 403 `account_disabled`, 429 `rate_limited` |
| `POST` | `/api/auth/logout` | public | 204, idempotent |
| `GET` | `/api/auth/me` | session | 200 `{ data: { user } }` |
| `PATCH` | `/api/auth/me` | session | `{ timezone?, notifications? }`; history is not recalculated. `notifications` is `{ enabled, summaryTime? }` |
| `POST` | `/api/auth/password` | session | `{ currentPassword, newPassword }` → 204; other sessions revoked |
| `GET` | `/api/me/stats` | session | own profile and statistics (`{ user, stats }`); no `userId` parameter |
| `GET` | `/api/me/dashboard` | session | own profile, statistics, read-only 84-day/12-week activity history and 30-day per-task statistics (`{ user, stats, activity, series }`) |

`user` is `{ id, username, timezone, notifications, role, status, createdAt, lastLoginAt }` — never a password hash. `notifications` defaults to `{ enabled: false, summaryTime: "09:00" }`.

### Push notifications

| Method | Path | Access | Notes |
| --- | --- | --- | --- |
| `GET` | `/api/push/config` | public | `{ enabled, publicKey }`; the VAPID key is meant to be shipped to browsers |
| `GET` | `/api/push/subscriptions` | session | own devices `{ id, endpoint, userAgent, createdAt, lastSeenAt }` |
| `POST` | `/api/push/subscriptions` | session | `{ endpoint, keys: { p256dh, auth } }`; 201 new, 200 refreshed, 409 over 10 devices |
| `DELETE` | `/api/push/subscriptions/:id` | session | 204; foreign/unknown ids are 404 |

Push itself is sent by the reminder worker, not by an HTTP request: one neutral daily summary (`«Незакрытых задач: N»`) at the user's local `summaryTime`, with a per-user/day de-duplication record.

### Days and instances

| Method | Path | Access | Notes |
| --- | --- | --- | --- |
| `GET` | `/api/days/:date` | session / service | materialises the day; returns tasks, weekly goals, summary |
| `GET` | `/api/days?from&to` | session / service | up to 62 days of summaries for the strip |
| `POST` | `/api/days/:date/tasks` | session / service | create a series starting on that date |
| `PATCH` | `/api/instances/:id` | session / service | `{ delta }`, `{ status: "skipped" \| "open" }`, or `{ date: "YYYY-MM-DD" }` to move one open occurrence |
| `DELETE` | `/api/instances/:id` | session / service | delete one today/future occurrence (soft-delete, not re-materialised) |
| `GET` | `/api/weeks/:week` | session / service | weekly goals (`YYYY-Www`) |
| `PATCH` | `/api/week-instances/:id` | session / service | `{ status: "closed" \| "open" }` |
| `GET` | `/api/series` | session / service | active and stopped series |
| `PATCH` | `/api/series/:id` | session / service | title / target / `reminderTime` / `timeOfDay` / `note` / recurrence; open today/future instances and future materialisation follow, closed/past keep snapshots |
| `DELETE` | `/api/series/:id` | session / service | stop from today, keep the past |
| `DELETE` | `/api/series/:id?from=YYYY-MM-DD` | session / service | stop from that date (today or future), keep earlier days |

Day response:

```json
{
  "data": {
    "date": "2026-11-22",
    "today": "2026-11-22",
    "editable": true,
    "tasks": [
      { "id": "…", "seriesId": "…", "title": "почистить зубы", "progress": 1, "targetCount": 2, "status": "open", "recurrenceType": "daily", "reminderTime": "08:30", "timeOfDay": "morning", "note": "читать перед сном" }
    ],
    "weeklyGoals": [],
    "summary": { "total": 1, "closed": 0, "skipped": 0, "open": 1 },
    "isClosed": false
  }
}
```

Rules:

- progress is clamped to `0..targetCount`; `+1` past the target → 409 `already_closed`;
- `−1` from closed reopens the task;
- today and yesterday are editable; older past → 403 `past_day_readonly`; future → 403 `future_day_readonly`;
- deletion is allowed for today and future days; older past → 403 `past_day_readonly`; deleted occurrences are soft-deleted and never re-materialised;
- the service key must pass `userId` (query or body) on day endpoints.

### Recurrence

```json
{
  "title": "зарядка",
  "targetCount": 2,
  "reminderTime": "08:30",
  "recurrence": {
    "type": "weekly",
    "weekday": 0,
    "startDate": "2026-11-22",
    "endDate": "2026-12-31",
    "maxOccurrences": 20
  }
}
```

Types: `once`, `daily`, `weekly` (single `weekday`, 0 = Monday), `weekly_days` (a sorted `weekdays` array, 0 = Monday), `every_n_days` (`intervalDays` 2–365), `weekly_flexible` (a weekly goal). `endDate` and `maxOccurrences` are optional; if both are set, the series ends on whichever comes first. `startDate` is forced to the day in the URL. A single selected day in the UI is stored as `weekly`; `weekly_days` is used for two or more days.

`reminderTime` is a series-level setting (`HH:MM`, local time), not part of the recurrence rule; send it together with `title`/`targetCount` on create or update. `null` or `""` clears it. `timeOfDay` (`morning`, `day`, `evening`, or `null`/`""`) and `note` (string up to 500 characters, `null`/`""` clears) are series-level settings too.

### Admin

Requires an admin session or the service key. A regular user gets 403.

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/admin/users` | users + statistics |
| `GET` | `/api/admin/users/:id` | profile + statistics |
| `GET` | `/api/admin/users/:id/days?from&to` | read-only calendar range |
| `GET` | `/api/admin/users/:id/days/:date` | read-only day (`editable: false`) |
| `GET` | `/api/admin/users/:id/weeks/:week` | read-only weekly goals |
| `POST` | `/api/admin/users` | `{ username, password, timezone? }`; role is always `user` |
| `PATCH` | `/api/admin/users/:id` | `{ status }`; disabling revokes sessions |

Statistics per user:

| Field | Definition |
| --- | --- |
| `totalTasks` | active series |
| `plannedToday` / `closedToday` | instances planned and closed today (user's time zone) |
| `streakDays` | consecutive closed non-empty days; empty days are skipped, today may still be open |
| `closedDays` | closed days in the last 30 days |
| `closedPct` | closed ÷ non-empty days, 0–100 |
| `avgPerDay` | closed instances ÷ days since registration |
| `weeklyPlanned` / `weeklyClosed` | weekly goals planned and closed on the current ISO week |
| `weeklyClosedPct` | fully closed weeks among the last 4 weeks that had goals |
| `weeklyStreak` | consecutive closed weeks; an open current week does not break it |

### Errors

`{ error: { code, message, details?, requestId } }`.

Codes: `unauthorized` (401), `invalid_password` (401), `forbidden` / `registration_closed` / `account_disabled` / `forbidden_origin` / `past_day_readonly` / `future_day_readonly` / `past_week_readonly` / `future_week_readonly` (403), `invalid_date` / `invalid_week` / `invalid_range` / `invalid_id` / `invalid_body` / `validation_error` / `invalid_query` / `invalid_json` / `cannot_disable_self` (400), `not_found` (404), `cannot_disable_admin` (400), `already_closed` / `already_stopped` / `username_taken` / `not_open` / `target_occupied` (409), `payload_too_large` (413), `rate_limited` (429).

### Service key examples

```bash
export API_KEY=$(grep '^API_KEY=' .env | cut -d= -f2-)
BASE=http://127.0.0.1:3000
USER_ID=<24-hex user id>

curl -s -H "x-api-key: $API_KEY" "$BASE/api/days/2026-11-22?userId=$USER_ID"
curl -s -H "x-api-key: $API_KEY" "$BASE/api/admin/users"
```

## Time zones and days

- Dates are stored as `YYYY-MM-DD` calendar strings; arithmetic uses UTC so DST never shifts a day.
- `users.timezone` (IANA) decides what "today" means and which day a mutation belongs to. Browser aliases such as `Asia/Ho_Chi_Minh` are accepted and stored as chosen (Node resolves them to `Asia/Saigon` internally; Intl supports both). The settings select always includes the stored zone and `UTC`.
- Changing the time zone does not rewrite history: instances and events already carry their calendar date.
- Weeks start on Monday; the week key is ISO (`2026-W47`).
- Deleted occurrences are soft-deleted, so later materialisation does not bring them back. Tombstones are purged when their series is stopped.

## How days are materialised

Instances are created lazily when a day, week or range is requested (`$setOnInsert` + a unique index, so repeated calls never duplicate). A range is limited to 62 days; statistics use a 30-day window. Days earlier than the series start, after its end or after a stop are never created.

## Security

- **Passwords** — scrypt (`N=32768, r=8, p=1`), random salt, parameters embedded in the hash, constant-time comparison; minimum 10 characters.
- **Sessions** — 32-byte opaque token in an `HttpOnly`, `SameSite=Lax` cookie; only the SHA-256 hash is stored; 7-day sliding expiry with a TTL index.
- **CSRF** — `SameSite=Lax` plus `Origin`/`Host` checks on unsafe cookie-authenticated requests.
- **No enumeration** — unknown users look like wrong passwords; foreign day/task ids return 404.
- **Rate limiting** — 10 failed logins per 15 minutes per IP+username and 10 wrong current passwords per user (in-memory).
- **Authorization** — `src/policy.ts` covers the admin surface; day/series ownership is enforced in services. The service key is a trusted credential documented as such.

**Known limitations:** no password reset; exactly one admin; the personal profile has no calendar (statistics, heatmap and trend chart only); iOS delivery is best-effort (OS-dependent) but verified on a real iPhone and Apple Watch; the service worker deliberately does not cache the shell for offline use.

## Tests

```bash
npm run mongo:up        # API tests need MongoDB
npm test                # fast suite
npm run test:coverage   # same suite + thresholds: 95% lines / 85% branches / 90% functions
npm run test:mobile     # Playwright: 320/390/1280, API stubbed, no Mongo
npm run lint            # ESLint (flat config + typescript-eslint)
npm run format:check    # Prettier
npm run typecheck       # tsc --noEmit: backend types
```

First mobile run: `npx playwright install --with-deps chromium webkit`. Manual visual review: `VISUAL=1 npx playwright test test/e2e/visual.spec.js`.

**494 node-теста** и отдельная мобильная e2e-матрица. Тесты остаются `.js` и импортируют backend-модули как `.ts` напрямую; типы в тестах не проверяются (`tsc` смотрит только `src/` и `scripts/`):

- `test/auth.test.js` — registration, login, rate limit (login and password change), sessions, passwords, time zone, notification settings (32).
- `test/me.test.js` — self profile and statistics, session-only access, no foreign data.
- `test/admin.test.js` — access matrix, batched day/weekly statistics, read-only days/weeks, admin invariants, user management (15).
- `test/days.test.js` — materialisation, recurrence dates (including multi-weekday), counters (including parallel +1), yesterday editing, skip/unskip, series edits/stops, reminder time, time of day, notes, weekly goals, CSRF, service-key mutations, isolation, time zone, DST and `:30/:45` boundaries (46).
- `test/push.test.js` — push subscriptions API: VAPID config, ownership, validation, device cap, idempotent re-subscribe, cleanup.
- `test/reminders.test.js` — reminder selection: daily summary and per-task reminders, local time zone (including browser aliases), summary/task time, materialisation, de-duplication, empty/closed tasks, expired devices, retry cap.
- `test/unit/{time,recurrence}.test.js` — calendar math, ISO weeks, time zones (including browser aliases), all recurrence rules (single and multi-weekday), reminder-time and time-of-day validation (43).
- `test/unit/{notifications,push-sender,push-client,password-field,reminder-time}.test.js` — notification settings, web-push failure classification, browser push helpers, password visibility toggle, reminder-time parsing/normalisation.
- `test/unit/timezones.test.js` — time-zone select options: UTC is always offered and a stored alias missing from the current browser list stays selected.
- `test/unit/dst.test.js` — DST transitions and half/quarter-hour zones.
- `test/unit/config.test.js` — env validation and defaults (including VAPID combinations).
- `test/unit/repo-bulk.test.js` — duplicate-key and non-duplicate bulk upsert paths.
- `test/unit/profile.test.js`, `test/unit/auth-service.test.js` — profile envelopes and auth error propagation.
- `test/unit/date-parity.test.js` — one contract for client and server date helpers.
- `test/unit/milestones.test.js` — read-only milestone thresholds derived from statistics and activity.
- `test/unit/pull-to-refresh.test.js` — touch gesture thresholds, scrolled/interactive guards, cleanup.
- `test/unit/{passwords,tokens,credentials,sessions,policy,stats,cookies,rateLimit,api,state,router}.test.js` — pure logic, reducers, client, router.
- `test/integration/ui.test.js` — real `index.html` in jsdom: login/registration with TZ, week strip, counters, collapsible create form with reminder time, weekday chips, time of day, templates and note, day grouping, inline series editor and reminder badge, yesterday editing, read-only days, weekly goals, profile/password (including password visibility toggles, stored time-zone alias and UTC option), notifications UI, admin calendar, weekly metrics, per-task statistics, deletion scope, self profile and settings (118).
- `test/static.test.js`, `test/db-wipe.test.js`, `test/errors.test.js`, `test/db-availability.test.js` — hosting, PWA assets, SPA fallbacks, wipe, 500/413 envelopes, Mongo preflight.
- `test/e2e/*.spec.js` — Playwright: no horizontal scroll at 320/390/430, form fields 16 px, tap targets 44 px, weekday chips, time-of-day groups, template chips and milestones, pull-to-refresh, password visibility toggle, two-row week strip, admin cards/table breakpoint, M7, desktop hover, PWA manifest/service-worker registration; API is stubbed with `page.route`, Mongo not needed (107 passed / 46 skipped by project matrix).

## Project layout

```
src/
  server.ts              entry: config, Mongo, indexes, HTTP, signals
  app.ts                 Express app: static UI + routers
  types.ts               Mongo documents, API views, status unions
  express.d.ts           Request augmentation (id, log, user, principal)
  config.ts              env parsing (API key, VAPID, flags)
  db.ts                  Mongo connection
  db/wipe.ts             dry-run/apply wipe of all user data
  domain/
    time.ts              dates, ISO weeks, time zones, local clock
    recurrence.ts        rules, occurrences, validation
    notifications.ts     reminder settings defaults and validation helpers
  stats.ts               day and weekly statistics
  services/
    days.ts              materialisation, day/range/week reads, progress, deletion
    series.ts            series create/update/stop
    push.ts              subscription validation, ownership, device cap
    pushSender.ts        web-push wrapper (VAPID, failure classification)
    reminders.ts         daily summary selection, de-duplication, retries
  repos/                 users, sessions, series, day/week instances, push, events
  routes/                auth, me, days/series, push, admin
  middleware/            principal, sessions, errors, logs
  auth/                  passwords, tokens, sessions, service, rate limit
public/
  index.html             shell + PWA meta
  manifest.webmanifest   PWA manifest
  sw.js                  service worker: push + notification click, no caching
  icons/                 PWA and apple-touch icons
  styles.css             zen theme, week strip, counters, forms
  app.js                 mountApp: composition root, router, guards, SW registration
  screens/{auth,day,profile,self,admin}.js
  lib/{api,router,state,nav,session-cache,day-view,day-render,month-view,profile-view,dashboard-view,stats-view,auth-view,admin-view,dates,dom,push,pull-to-refresh,password-field,reminder-time,timezones,ui-error}.js
scripts/db-wipe.ts       CLI wrapper
scripts/reminders.ts     reminder worker (--once for a single pass)
docs/                    plans and decision logs
test/                    suites, helpers/server.js, helpers/fake-api.js
  e2e/                   Playwright layout + PWA tests, API stubs, static server
playwright.config.js     projects 320/390/1280, webServer, trace/screenshot
```

## Database reset

```bash
npm run db:wipe            # dry run: prints counts, deletes nothing
npm run db:wipe -- --yes   # deletes users, sessions, series, instances, push data, events
```

Back up first if the data matters: `docker compose exec mongo mongodump --db tasks --archive=/tmp/tasks.gz`.

## Troubleshooting

- **`API_KEY is required`** — copy `.env.example` to `.env`.
- **`ECONNREFUSED 127.0.0.1:27017`** — `npm run mongo:up`.
- **`EADDRINUSE :3000`** — stop `dev:stack`/`npm run dev` or change `PORT`.
- **Forgot the password** — no reset flow; register a new account or edit the hash manually.
- **Login redirects in a loop** — cookies blocked, or `COOKIE_SECURE=true` over plain HTTP.
- **A day looks empty** — recurring series only materialise from their `startDate`; check the series start.
- **Task can't be marked** — today and yesterday are editable (until the end of today); older days and future days are read-only.

## Релиз и деплой

План: [plan-release.md](plan-release.md).

- [x] Репозиторий на GitHub (private): [stgolovin/taskServer](https://github.com/stgolovin/taskServer)
- [x] CI на GitHub Actions (Mongo, lint, format, coverage, mobile e2e) — [workflow](../.github/workflows/ci.yml), [Actions](https://github.com/stgolovin/taskServer/actions)
- [x] Production-окружение: сервер, домен `habitude.ru` + `www`, Caddy/TLS и prod-compose
- [x] Деплой на сервер: https://habitude.ru (2026-12-03, ручной по SSH — [runbook](runbook.md))
- [ ] Эксплуатация: бэкап Mongo, внешний мониторинг, firewall и branch protection — [plan-release](plan-release.md)

## Планы для улучшения

**Выполнено:** [plan-calendar](plan-calendar.md) — дни/recurrence/TZ; [plan-users](plan-users.md) — аккаунты и изоляция; [plan-edits](plan-edits.md) — вчерашний день, недельная статистика, формы; [plan-next](plan-next.md) — админ-календарь, тесты, покрытие, билдеры; [plan-self-profile](plan-self-profile.md) — личный профиль `/users/:id`; [plan-code-health](plan-code-health.md) — этапы 0–6; [plan-mobile](plan-mobile.md) — мобильная адаптация и Playwright-геометрия; [plan-dashboard](plan-dashboard.md) — месячная сетка и дашборд статистики; [plan-move-task](plan-move-task.md) — перенос задания на другой день; [plan-pwa-push](plan-pwa-push.md) — PWA и Web Push для iOS (2026-12-03; проверено на iPhone и Apple Watch 2026-12-12); [plan-perf](plan-perf.md) — воспринимаемая скорость: modulepreload, параллельный день, мутации без reload, кэш пользователя и скелетон (2026-12-13); [plan-typescript](plan-typescript.md) — TypeScript на бэкенде без сборки (2026-12-14).

**Открыто:** [plan-release](plan-release.md) — эксплуатация (бэкап, мониторинг, firewall); ручной прогон на реальном Android.

**Запланировано:** [plan-habits](plan-habits.md) — напоминания по каждому заданию, гибкие расписания (несколько дней недели, раз в месяц), статистика и стрики по заданиям, группы/время дня, быстрые победы (заметки, шаблоны, вехи).

Правила для агентов и разработчиков: [AGENTS.md](../AGENTS.md).

**Playwright:** в B2–C4 был отклонён как общая E2E-инфраструктура; 2026-11-25 согласовано ограниченное исключение — мобильные layout-тесты в `test/e2e`, с 2026-11-26 они входят в CI обязательным job, см. [plan-mobile.md](plan-mobile.md). 2026-12-03 точечно добавлена минимальная PWA-проверка (manifest и регистрация service worker) — [plan-pwa-push.md](plan-pwa-push.md) §0.
