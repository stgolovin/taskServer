# Задачи

[![CI](https://github.com/stgolovin/taskServer/actions/workflows/ci.yml/badge.svg)](https://github.com/stgolovin/taskServer/actions/workflows/ci.yml)

Спокойный календарный трекер задач: повторяющиеся задания, счётчики, недельные цели, статистика и напоминания. Работает в браузере и как PWA на iPhone.

**[habitude.ru](https://habitude.ru)** — живая версия с открытой регистрацией.

<p align="center">
  <img src="docs/screenshots/day-mobile.png" alt="Экран дня на телефоне" width="300" />
  <img src="docs/screenshots/dashboard-desktop.png" alt="Профиль со статистикой" width="440" />
</p>

## Возможности

- **Повторения** — раз в день, по выбранным дням недели, каждые N дней, недельные цели; окончание по дате или числу повторов.
- **День** — счётчики `1/2`, пропуск, перенос одного вхождения, мягкое удаление; правка сегодня и вчера.
- **Календарь** — недельная полоса и месяц; часовой пояс на пользователя.
- **Организация** — секции «утро / день / вечер», заметки, шаблоны, напоминание на каждое задание.
- **Статистика** — серии дней и недель, heatmap за 12 недель, график за 30 дней, проценты и стрики по заданиям, вехи.
- **PWA и push** — установка на iOS 16.4+, ежедневная сводка и напоминания по задачам.
- **Админка** — read-only календарь пользователей и управление аккаунтами.

## Стек

**Node.js 22.18+** · **TypeScript** · **Express 5** · **MongoDB 7** · фронтенд без фреймворка и сборки: ES-модули и один CSS.

Бэкенд на TypeScript, но шага сборки нет: Node исполняет `.ts` напрямую, стирая типы. `tsc --noEmit` проверяет контракты в CI.

Тесты — `node:test`, `supertest`, `jsdom` и Playwright для мобильной геометрии. CI — GitHub Actions: Node 22/24, MongoDB, mobile e2e и сборка Docker-образа.

## Под капотом

- Слои `domain` → `repos` → `services` → `routes`: правила отдельно от Mongo и Express.
- Контракты в `src/types.ts`: документы Mongo, view-модели API и union'ы статусов; репозитории типизированы через `Collection<TDoc>`.
- Ленивая материализация дней (`$setOnInsert` + unique index) и снапшоты вхождений серии.
- Cookie-сессии, scrypt, проверка Origin на мутациях; отдельный service key для скриптов.
- Отдельный worker для Web Push; PWA без кэша оболочки — деплой подхватывается сразу.

## Запуск

```bash
npm install
cp .env.example .env
npm run mongo:up
npm run dev        # http://127.0.0.1:3000
```

Первый зарегистрированный пользователь становится администратором. Прод — Docker Compose и Caddy с автоматическим TLS.

## Качество

```bash
npm test              # node:test: API-интеграция и UI
npm run test:coverage # пороги 95 / 85 / 90
npm run test:mobile   # Playwright: 320 / 390 / 1280
npm run typecheck     # tsc --noEmit: типы бэкенда
```

487 тестов, ESLint, Prettier и проверка типов в CI; покрытие и мобильная вёрстка проверяются на каждый push.

## Документация

- [docs/reference.md](docs/reference.md) — API, конфигурация, схема данных, тесты.
- [docs/runbook.md](docs/runbook.md) — деплой и эксплуатация.
- [docs/plan-habits.md](docs/plan-habits.md) и другие `docs/plan-*.md` — журнал архитектурных решений.
- [AGENTS.md](AGENTS.md) — правила для агентов и разработчиков.

---

Личный проект: сделан для собственных ежедневных задач и как демонстрация подхода — маленький стек без сборки, типы без компиляции, тесты, CI и аккуратная эксплуатация.
