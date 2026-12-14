# AGENTS.md

Правила для любого агента или разработчика, который меняет этот проект.
Читать перед началом работы. Явные указания пользователя важнее этого файла.

## 1. Где читать архитектурные решения

Порядок:

1. [README.md](README.md) — обзор, возможности, стек и быстрый старт; [docs/reference.md](docs/reference.md) — API, схема данных, конфигурация, тесты.
2. [docs/plan-code-health.md](docs/plan-code-health.md) — технический долг, этапы 0–6, принятые решения ревью.
3. [docs/plan-release.md](docs/plan-release.md) — GitHub, CI, подготовка к деплою, деплой.
4. [docs/plan-edits.md](docs/plan-edits.md) — правка вчерашнего дня, недельная статистика, формы.
5. [docs/plan-next.md](docs/plan-next.md) — админ-календарь, покрытие, тестовые билдеры.
6. [docs/plan-self-profile.md](docs/plan-self-profile.md) — личный профиль `/users/:id`.
7. [docs/plan-mobile.md](docs/plan-mobile.md) — мобильная адаптация, e2e-геометрия, M7.
8. [docs/plan-pwa-push.md](docs/plan-pwa-push.md) — PWA и Web Push для iOS (реализовано 2026-12-03; доставка проверена на iPhone и Apple Watch 2026-12-12).
9. [docs/plan-dashboard.md](docs/plan-dashboard.md) — месячная сетка и дашборд статистики.
10. [docs/plan-move-task.md](docs/plan-move-task.md) — перенос одного вхождения задания.
11. [docs/plan-habits.md](docs/plan-habits.md) — напоминания по заданиям, гибкие расписания, статистика по заданиям, группы, быстрые победы (S1, S2a, S3, S4a и S5 реализованы 2026-12-14; S2b и S4b опциональны).
12. [docs/plan-perf.md](docs/plan-perf.md) — воспринимаемая скорость на телефоне: modulepreload, параллельный день, мутации без reload, кэш пользователя и скелетон (P1–P4, запланировано).
13. [docs/plan-typescript.md](docs/plan-typescript.md) — TypeScript на бэкенде без сборки (выполнено 2026-12-14).
14. [docs/test-audit.md](docs/test-audit.md) — история аудита тестов.

Планы — это **журнал принятых решений**, а не черновики. Не переписывай историю; добавляй статус/новый раздел.
Если задача противоречит плану — спроси пользователя, а не выбирай молча.

## 2. Стек

- **Backend:** Node.js >= 22.18 (Docker — Node 24), TypeScript, Express 5, MongoDB 7, драйвер `mongodb` 7, ESM. Node исполняет `.ts` напрямую (стирание типов), шага сборки и `dist/` нет.
- **Frontend:** vanilla ES modules + один CSS, без фреймворка и без бандлера.
- **Тесты:** `node:test`, `supertest`, `jsdom`, реальная MongoDB для интеграционных тестов.
- **Качество:** Prettier, ESLint flat config + `typescript-eslint`, `tsc --noEmit`, `node --experimental-test-coverage`.
- **Инфраструктура:** Docker Compose, Mongo 7.

Типы backend'а живут в [`src/types.ts`](src/types.ts) (документы Mongo, view-модели, union'ы), запрос дополняет [`src/express.d.ts`](src/express.d.ts). Осознанно: `public/` без типов, тесты остаются `.js`, `req.body` — `any` (валидация ручная).

Не добавляй runtime-зависимости без явной необходимости и согласования. `web-push` согласован как production-зависимость 2026-12-03 для PWA-push — [docs/plan-pwa-push.md](docs/plan-pwa-push.md) §0.
Playwright разрешён точечно в `test/e2e` (devDependency): мобильные layout-тесты и минимальная PWA-проверка (manifest/регистрация service worker); с 2026-11-26 они входят в CI обязательным job, решение 2026-11-25 — [docs/plan-mobile.md](docs/plan-mobile.md), решение по PWA — [docs/plan-pwa-push.md](docs/plan-pwa-push.md) §0. Другие E2E-сценарии и общая E2E-инфраструктура по-прежнему не добавляются без отдельного решения.
Dev-зависимости для линтинга/тестов допустимы.

## 3. Команды

```bash
npm install
npm run dev:up            # MongoDB в Docker на 127.0.0.1:27017
npm run dev               # локальная разработка (app на хосте)
npm run dev:stack         # app+mongo в Docker на 127.0.0.1
npm run mongo:up          # alias для dev:up
npm start                 # локальный production-режим

npm test                  # быстрый набор
npm run test:coverage     # покрытие + пороги 95/85/90
npm run test:mobile       # Playwright: мобильная геометрия, 320/390/1280, без Mongo
REQUIRE_DB=1 npm test     # падать, если Mongo недоступна
npm run lint              # ESLint
npm run format:check      # Prettier check
npm run format            # Prettier write
npm run typecheck         # tsc --noEmit: типы backend'а

npm run prod:config       # проверить production compose-каркас
npm run reminders -- --once  # один проход планировщика push-напоминаний (нужны VAPID-ключи)
npm run db:wipe           # dry-run, ничего не удаляет
npm run db:wipe -- --yes  # destructive: удаляет пользовательские данные
```

Перед разрушительными операциями (`db:wipe -- --yes`, удаление коллекций, деплой) — явное подтверждение пользователя.

## 4. Архитектура

### Backend

```
src/
  domain/      чистые правила: даты, ISO-недели, recurrence. Без Mongo/Express.
  repos/       только доступ к Mongo. Без бизнес-правил.
  services/    бизнес-логика; clock и зависимости инжектируются.
  routes/      HTTP: валидация входа, выбор статуса, ответы.
  middleware/  principal, session, errors, request logging.
  auth/        пароли, токены, сессии, валидация, rate limit.
  types.ts     контракты: документы Mongo, view-модели, union'ы
  express.d.ts расширение Express.Request полями middleware
  app.ts       сборка Express-приложения из зависимостей.
  server.ts    процесс: конфиг, Mongo, индексы, сигналы.
  stats.ts     статистика дня/недели (батчевые запросы).
```

Все файлы `src/` и `scripts/` — `.ts`; относительные импорты пишутся с расширением `.ts` (Node его не переписывает).

Правила:

- Бизнес-логика не живёт в роутерах или репозиториях.
- Репозитории — тонкие адаптеры; не добавляй туда правила.
- Время берётся из инжектированного `clock`; в сервисах не должно быть скрытого `new Date()` там, где важна тестируемость.
- `createApp` принимает зависимости; не читай env внутри роутеров/сервисов.

### Frontend

```
public/
  app.js       composition root: boot, router, guards, сборка экранов.
  screens/     auth, day, profile, self, admin — фабрики createXScreen(...).
  lib/         api, router, state, nav, views, dates, dom, ui-error.
```

Правила:

- `public/app.js` — только composition root; не добавляй туда бизнес-логику экранов.
- Экраны — фабрики; DOM-обработчики регистрируются при создании экрана, не на уровне модуля (иначе утечки при множественных `mountApp`).
- Состояние — через `store`/reducers в `public/lib/state.js`.
- Общий рендер дня — `day-render.js`, метрик — `stats-view.js`. Не дублируй разметку.

## 5. TDD и тесты

- Для изменения поведения сначала пиши **красный тест**, затем реализацию.
- Тесты остаются `.js` и импортируют `.ts` напрямую; типы в тестах не проверяются.
- API-тесты — интеграционные, с реальной MongoDB. Не подменяй БД фейком.
- UI-тесты — jsdom + реальный `index.html`; API подменяется только через `test/helpers/fake-api.js`.
- Геометрия и computed styles мобильного UI — Playwright (`test/e2e`, проекты 320/390/1280); API перехватывается `page.route`, Mongo не нужна.
- Используй `test/helpers/server.js` (`createTestServer`), `clock.js`, `fixtures`/fake API.
- Время в тестах — только через инжектированный clock. Никаких `Date.now()`/`new Date()` в проверках.
- Не используй `sleep`; для UI — `flushUntil(predicate)`.
- Каждый интеграционный файл — своя БД (`*_test`), `reset()` в `beforeEach`, `dropDatabase` в `after`.
- `REQUIRE_DB=1` должен падать при недоступной Mongo, а не скипать.
- Пороги покрытия: 95% строк / 85% ветвей / 90% функций (в CI/локально `test:coverage`).
- Не гонись за 100% и не пиши тесты ради тестов. Тест должен проверять поведение/контракт.
- При изменении API-контракта обновляй тесты и README.

## 6. Данные и время

- Даты — строки `YYYY-MM-DD`; арифметика — через UTC-хелперы `src/domain/time.ts`.
- Часовой пояс пользователя определяет только «какой сегодня день»; он не пересчитывает историю.
- Не используй локальные `Date`-операции для календарных дат.
- DST и зоны `:30/:45` покрыты `test/unit/dst.test.js`; не ломай parity клиент/сервер.
- Материализация дней — ленивая, `$setOnInsert` + unique index. Повторный запрос не должен создавать дубли.
- Удалённый экземпляр дня — soft-delete tombstone (`status: 'deleted'`). **Нельзя** ставить на него TTL: материализация воскресит задачу. Tombstones очищаются только при остановке серии (`purgeDeleted`).
- `GET`-эндпоинты статистики **не должны писать в БД**. Недельные цели считаются по существующим `week_instances`.
- `task_events` имеют TTL 180 дней.
- Push: `push_subscriptions` — одна запись на endpoint (уникальный индекс), до 10 устройств на пользователя; `push_reminders` — дедуп `userId+date+type` и TTL 45 дней.

## 7. API и безопасность

- Успех — `{ data: ... }`, ошибка — `{ error: { code, message, details?, requestId } }`.
- Ошибки — через `HttpError`/хелперы; не отдавай внутренние детали 500.
- ID — 24-hex; чужие/несуществующие ресурсы — `404`, не раскрывай существование.
- Cookie-сессии: opaque token, хэш в БД, `HttpOnly`, `SameSite=Lax`, Origin-проверка на мутациях.
- Пароли — scrypt; сравнение timing-safe; rate limit логина и смены пароля.
- Сервисный ключ — доверенный; на day-эндпоинтах обязан передать `userId`.
- Админ видит чужие дни только read-only; пользователь — только свои.
- Не логируй пароли/токены, а также endpoint/ключи push-подписок. Не коммить `.env` и реальные секреты.

## 8. UI-правила

- UI-тексты — русские; тон спокойный, минималистичный.
- Кнопки-иконки обязаны иметь `aria-label` и `title` с осмысленным действием.
- Действия задачи появляются на hover **только через opacity**; hover-правило не должно менять padding/margin/height/width/display/gap (иначе верстка скачет).
- Используй общие `day-render.js`, `stats-view.js`, `day-view.js`; не дублируй DOM.
- Личный профиль `/users/:id` — статистика без календаря. Админский `/admin/users/:id` — read-only календарь.
- Настройки — `/profile`; кнопка «Настройки», не «Профиль».
- Не добавляй новый экран, не обновив роутер и навигацию.

## 9. SPA-маршруты

- Fallback — wildcard: любой GET, кроме `/api/*`, `/health` и путей с расширением, отдаёт `index.html`.
- Не возвращай явный список путей в `src/app.ts`.
- Новый клиентский маршрут: `public/lib/router.js` + навигация/ссылки + тест.
- `/api/*` всегда JSON, включая 404.

## 10. Код и форматирование

- Prettier — обязателен; `npm run format:check` должен проходить.
- ESLint — обязателен; не оставляй неиспользуемые импорты/переменные.
- TypeScript: только erasable syntax (без `enum`/`namespace`), импорты типов — `import type`; `npm run typecheck` должен проходить.
- Мёртвый код удаляется, а не комментируется: неиспользуемые функции, экспорты, CSS-классы, тестовые helpers.
- Не добавляй legacy/фасадные API без явного запроса.
- Не оставляй `TODO`/`FIXME` без задачи в плане.
- Комментарии — по делу; не пересказывай код.

## 11. Git, релиз и деплой

- Репозиторий живёт на GitHub (`main`). Не делай `git init`, commit, push, создание репозитория или деплой без явного указания пользователя.
- CI реализован и зелёный (2026-11-26, [docs/plan-ci.md](docs/plan-ci.md)). Production развёрнут на https://habitude.ru (2026-12-03, [docs/runbook.md](docs/runbook.md)), деплой ручной по SSH; branch protection не включён. Статус и остаток — [docs/plan-release.md](docs/plan-release.md).
- Секреты — только через env/секреты CI; `.env` в git не попадает.
- Production: HTTPS, `COOKIE_SECURE=true`, сильный `API_KEY`, закрытый Mongo-порт. `REGISTRATION_OPEN` задаётся по решению пользователя; с 2026-12-14 регистрация открыта для набора новых аккаунтов.

## 12. Definition of Done

Перед завершением задачи:

- [ ] `npm test` зелёный.
- [ ] `npm run test:coverage` не ниже порогов.
- [ ] `npm run lint` зелёный.
- [ ] `npm run format:check` зелёный.
- [ ] `npm run typecheck` зелёный.
- [ ] `npm run test:mobile` зелёный, если менялся UI/вёрстка.
- [ ] Для изменений API/поведения обновлены README и/или docs/reference.md.
- [ ] Для архитектурных решений обновлён соответствующий план в `docs/`.
- [ ] Для UI-изменений проверен внешний вид (скриншот/headless Chrome).
- [ ] Docker-образ пересобран, если менялся runtime-код; healthcheck зелёный.
- [ ] Нет мёртвого кода, новых секретов и незадокументированных breaking changes.

## 13. Текущие осознанные ограничения

- CI зелёный; production развёрнут (habitude.ru), но без бэкапа Mongo и внешнего мониторинга; автодеплоя нет.
- Один админ; нет удаления пользователей; нет сброса пароля.
- Rate limit логина/пароля — в памяти процесса.
- Бэкенд типизирован, но фронтенд и тесты типов не проверяют; `req.body` — `any` ([plan-typescript.md](docs/plan-typescript.md) §5).
- Manifest маршрутов и отдельная tombstone-коллекция признаны избыточными.
- Playwright разрешён для мобильных layout-тестов и минимальной PWA-проверки (`test/e2e`); остальные E2E-сценарии не входят. Браузеры в тестах блокируют service worker (`serviceWorkers: 'block'`), кроме `pwa.spec.js`.
- Soft-deleted tombstones очищаются при остановке серии; глобального cleanup нет.
