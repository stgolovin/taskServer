# Tasks

[![CI](https://github.com/stgolovin/taskServer/actions/workflows/ci.yml/badge.svg)](https://github.com/stgolovin/taskServer/actions/workflows/ci.yml)

A calm, calendar-based task manager: recurring tasks, counters, weekly goals, statistics and reminders. Works as a regular web app and as an installable PWA on iPhone.

**[habitude.ru](https://habitude.ru)** — live instance with open registration. The UI is in Russian.

<p align="center">
  <img src="docs/screenshots/day-mobile.png" alt="Day screen on a phone" width="300" />
  <img src="docs/screenshots/dashboard-desktop.png" alt="Profile with statistics" width="440" />
</p>

## Features

- **Recurrence** — daily, selected weekdays, every N days, weekly goals; optional end date or number of repetitions.
- **The day** — counters (`1/2`), skip, move a single occurrence, soft delete; today and yesterday are editable.
- **Calendar** — week strip and month view; a time zone per user.
- **Organisation** — morning / day / evening sections, notes, templates and a reminder time per task.
- **Statistics** — day and week streaks, 12-week heatmap, 30-day chart, per-task completion and streaks, milestones.
- **PWA and push** — installable on iOS 16.4+, daily summary and per-task reminders.
- **Admin** — read-only user calendar and account management.

## Stack

**Node.js 22.18+** · **TypeScript** · **Express 5** · **MongoDB 7** · frontend with no framework and no bundler: ES modules and one CSS file.

The backend is TypeScript with no build step: Node runs `.ts` directly by stripping types, and `tsc --noEmit` checks the contracts in CI. Types live in `src/types.ts`; repositories are typed via `Collection<TDoc>`.

Tests: `node:test`, `supertest`, `jsdom`, and Playwright for mobile layout geometry. CI runs on GitHub Actions: Node 22/24, MongoDB, mobile e2e and a Docker image build.

## Under the hood

- Layers `domain` → `repos` → `services` → `routes`: business rules stay away from Mongo and Express.
- Lazy day materialisation (`$setOnInsert` + unique index) and snapshots on series occurrences.
- Cookie sessions, scrypt, Origin checks on mutations, plus a service key for scripts.
- A separate worker for Web Push; the PWA does not cache the shell, so a deploy is picked up immediately.

## Getting started

```bash
npm install
cp .env.example .env
npm run mongo:up
npm run dev        # http://127.0.0.1:3000
```

The first registered user becomes the administrator. Production runs on Docker Compose behind Caddy with automatic TLS.

## Quality

```bash
npm test              # node:test: API integration and UI
npm run test:coverage # thresholds 95 / 85 / 90
npm run test:mobile   # Playwright: 320 / 390 / 1280
npm run typecheck     # tsc --noEmit: backend types
```

494 tests, ESLint, Prettier and type-checking in CI; coverage and mobile layout are verified on every push.

## Documentation

- [docs/reference.md](docs/reference.md) — API, configuration, data schema, tests.
- [docs/runbook.md](docs/runbook.md) — deployment and operations.
- [docs/plan-habits.md](docs/plan-habits.md) and other `docs/plan-*.md` files — the architecture decision log.
- [AGENTS.md](AGENTS.md) — rules for agents and contributors.

---

A personal project: built for my own daily tasks and as a demonstration of the approach — a small stack without a bundler, types without compilation, tests, CI and careful operations.
