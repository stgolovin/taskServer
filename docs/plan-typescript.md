# План: TypeScript на бэкенде без сборки

Статус: **выполнено** (2026-12-14). Решение принято по вопросу «сколько стоит перейти на TypeScript»; выбран вариант A — типизируем только backend, фронтенд остаётся на vanilla JS.

Связанные документы: [AGENTS.md](../AGENTS.md), [README.md](../README.md), [reference.md](reference.md), [plan-code-health.md](plan-code-health.md).

---

## 1. Решение и границы

| Что | Решение |
| --- | --- |
| Backend `src/`, `scripts/` | TypeScript, исполняется Node напрямую (стирание типов), без шага сборки и без `dist/` |
| Frontend `public/` | Без изменений: vanilla ES modules, без сборки и без типов |
| Тесты `test/` | Остаются `.js`; импортируют `.ts` напрямую |
| Проверка типов | `npm run typecheck` → `tsc --noEmit`, отдельный шаг в CI |
| Линтер | `typescript-eslint` (recommended, без type-aware правил) |
| Runtime-зависимости | Не добавлены; `typescript`, `typescript-eslint`, `@types/*` — только devDependencies |

Это отменяет пункт «Полная типизация/TypeScript» из [plan-code-health.md](plan-code-health.md) §11 в части backend. Фронтенд по-прежнему вне области: браузер не умеет исполнять TypeScript, а сборку/бандлер мы осознанно не вводим ([plan-perf.md](plan-perf.md) §1).

## 2. Как это работает

- Node 22.18+ / 24 стирает типы «из коробки»: `node src/server.ts` запускает код без флагов. Поэтому `engines` поднят до `>=22.18`, Docker и CI уже на Node 24.
- В относительных импортах явно указано расширение `.ts` (`./domain/time.ts`): Node не переписывает `.js` → `.ts`.
- `tsconfig.json`: `strict`, `noEmit`, `allowImportingTsExtensions`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `noUnusedLocals/Parameters`.
  - `verbatimModuleSyntax` обязывает писать `import type` — типы гарантированно стираются и не тянут runtime-модули.
  - `erasableSyntaxOnly` запрещает `enum`, `namespace` и parameter properties — то, что Node не умеет стирать.
- Типы живут в [`src/types.ts`](../src/types.ts): документы Mongo (`UserDoc`, `SeriesDoc`, `DayInstanceDoc`, …), view-модели API (`TaskView`, `DayView`, `UserStats`, …), union'ы (`DayStatus`, `RecurrenceType`, `Principal`, …). Модуль не имеет runtime-кода.
- [`src/express.d.ts`](../src/express.d.ts) расширяет `Express.Request` полями, которые ставит наше middleware: `id`, `log`, `user`, `session`, `sessionToken`, `principal`.
- Репозитории типизированы через `Collection<TDoc>`; сервисы принимают `ReturnType<typeof createXRepo>`, а наружу отдают `ReturnType<typeof createXService>`.

## 3. Что изменилось

- 45 файлов `src/` и `scripts/` переименованы в `.ts` и типизированы (git видит это как delete+add).
- Импорты в `test/**` переписаны на `.ts`-спекуляторы; сами тесты остались JS.
- Новое: [`src/types.ts`](../src/types.ts), [`src/express.d.ts`](../src/express.d.ts), [`src/lib/mongo.ts`](../src/lib/mongo.ts) (классификация duplicate-key), [`tsconfig.json`](../tsconfig.json).
- `package.json`: `engines.node >= 22.18`, скрипты `start`/`dev`/`db:wipe`/`reminders` → `.ts`, новый `typecheck`, Prettier-глобы включают `.ts`.
- `Dockerfile`: `CMD ["node", "src/server.ts"]`; стадия сборки не нужна, `npm ci --omit=dev` не тянет TypeScript.
- CI: шаг `npm run typecheck` в job `quality`.
- ESLint: `typescript-eslint` recommended, базовый `no-unused-vars`/`no-undef` для `.ts` отключены, включены их TS-аналоги.

## 4. Что дали типы (по факту)

Живых дефектов компилятор не нашёл — 487 тестов и так покрывали поведение. Но он зафиксировал контракты и заставил явно обработать края:

- `findOneAndUpdate`/`updateById` возвращают `T | null`: в `skip`, `unskip`, `setWeekStatus`, `series.update`, `series.stop` и `admin.setStatus` появились ветки `notFound`. Раньше такой редкий гоночный случай дал бы `TypeError` → 500.
- `users.setStatus` и `auth.changeTimezone`/`changeNotifications` больше не возвращают «может быть null» в роутеры.
- `req.query`/`req.body` приходят как `unknown`/`string | string[] | ParsedQs`: `resolveUser`, `parseId`, `assertDate` явно сужают типы (`asserts value is string`).
- `normalizeNotificationSettings` принимает `unknown` и не падает на старых документах; `timeToMinutes` возвращает `number | null`, и сравнение с `>=` теперь явное (`?? 0` — ровно та же семантика, что у JS-коэрции).
- Dotted-обновления (`{ 'recurrence.startDate': … }`) типизированы как `UpdateFilter<SeriesDoc>`; драйвер допускает такие ключи.

## 5. Что осознанно не входит

- **Типизация `req.body`.** В `@types/express` тело — `any`, поэтому валидация входа остаётся ручной (как и была). Схемы (Zod-подобные) потребовали бы runtime-зависимости.
- **`checkJs` для `public/`.** Фронтенд остаётся без типов; при желании можно позже включить `jsconfig` + `@ts-check` точечно, без сборки.
- **Проверка типов в тестах.** `tsc` смотрит только `src/` и `scripts/`; 10 тыс. строк тестов не типизированы — это сознательный компромисс.
- **Runtime-валидация данных из Mongo.** Типы стираются; документы не проверяются на границе.

## 6. Издержки

- `typecheck` на 45 файлов — **≈0.9 с** локально; в CI добавляет шаг в job `quality`.
- devDependencies: `typescript`, `typescript-eslint`, `@types/node`, `@types/express`, `@types/web-push` (web-push v4 сам типов не поставляет, подходит `@types/web-push@3.6.x`).
- Node < 22.18 больше не поддерживается.
- Отладочные стек-трейсы указывают на `.ts`-строки (Node сохраняет позиции).

## 7. Проверки

- `npm run typecheck` — 0 ошибок.
- `npm test` — 487/487.
- `npm run test:coverage` — 98.73% строк / 87.46% ветвей / 96.70% функций (пороги 95/85/90).
- `npm run lint`, `npm run format:check` — зелёные.
- `npm run test:mobile` — Playwright зелёный; e2e-сервер поднимает `createApp` из `.ts`.
- Дымовой запуск `node src/server.ts` + `GET /health` → `{"status":"ok","db":"up"}`.

## 8. Возможные следующие шаги

1. `checkJs` + JSDoc на 5–6 горячих модулях `public/lib` (api, state, dates, day-render) — без сборки.
2. Типизированные схемы тела запроса вместо `any` (потребует согласования runtime-зависимости).
3. Общий контракт фронт/бэк: генерировать `.d.ts` из `src/types.ts` для JSDoc-импортов.
