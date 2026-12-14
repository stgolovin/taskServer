# План: техническое качество кода (code health)

Статус: **выполнено** (этапы 0–6); опциональные хвосты — см. конец документа.
Источник: полный обзор проекта от 2026-11-25.
Принцип: каждый этап — отдельный, самостоятельно проверяемый кусок. После каждого этапа `npm test` и `npm run test:coverage` зелёные, поведение осознанно изменено только там, где это указано.

---

## 0. Контекст и базовые цифры

| Показатель | Значение |
| --- | ---: |
| Код | ~10 500 строк (`src` 2 819, `public` 3 173, `test` 4 500) |
| Тесты | 266, зелёные |
| Покрытие | 97.8% строк / 85.6% ветвей / 94.8% функций |
| Runtime-зависимости | 2 (`express`, `mongodb`) |
| Линтер / форматтер / CI | нет |
| `npm audit --omit=dev` | 0 уязвимостей |

**Критических** проблем (потеря данных, дыра в доступе) не найдено. Есть мёртвый код, дублирование, несколько реальных дефектов и N+1 в статистике.

---

## 1. Принятые рамки

- Только **dev-зависимости** для линтера/форматтера; runtime-зависимости не растут.
- CI перенесён в [plan-release.md](plan-release.md); этапы выполнялись локально.
- B1 (DST) закрыт в рамках пост-плана; C3 ограниченно разрешён только для mobile layout ([plan-mobile.md](plan-mobile.md)).
- Форматирование и изменение поведения **не смешиваются** в одном этапе.
- Этапы 0–2 можно делать сразу; 3–5 — по желанию и по приоритету.
- Для каждого этапа: отдельный коммит/PR, зелёные тесты, обновлённый README при изменении поведения.

---

## 2. Карта этапов

| Этап | Название | Тип | Оценка | Зависит от |
| --- | --- | --- | ---: | --- |
| **0** | Форматтер, линтер, базовая гигиена | tooling | 2 ч | — |
| **1** | Мёртвый код и лишняя API-поверхность | cleanup | 1 ч | 0 |
| **2** | Дефекты и пограничные случаи | bugfix | 3 ч | 1 |
| **3** | Устранение дублирования | refactor | 4 ч | 2 |
| **4** | Производительность статистики и данные | performance | 5–6 ч | 2 |
| **5** | Декомпозиция фронтенда | refactor | 4–5 ч | 1 |
| **6** | Закрытие пробелов в тестах | tests | 2 ч | 2 |

Этапы 4 и 5 не зависят друг от друга; 6 можно делать параллельно с 4/5.
Суммарно ~20–23 часа, но каждый этап ценен сам по себе.

---

## 3. Этап 0. Форматтер, линтер, базовая гигиена

### Задачи

1. Добавить `.editorconfig` (LF, UTF-8, 2 пробела, финальный перевод строки).
2. Добавить Prettier (devDependency) и `.prettierrc`:
   `singleQuote: true`, `printWidth: 120`, `trailingComma: all`, `semi: true`.
3. Добавить ESLint flat config (devDependency):
   - `no-unused-vars`, `no-undef`, `no-constant-condition`;
   - отдельные environment-настройки для Node (`src`, `scripts`, `test`) и браузера (`public`);
   - `eslint-plugin-import` (или встроенные правила) для неиспользуемых импортов.
4. Добавить скрипты:
   ```json
   "lint": "eslint src public test scripts",
   "format": "prettier --write \"src/**/*.js\" \"public/**/*.js\" \"public/**/*.css\" \"public/**/*.html\" \"test/**/*.js\" \"scripts/**/*.js\"",
   "format:check": "prettier --check ..."
   ```
5. Удалить устаревший `eslint-disable-next-line` в [src/middleware/errors.js](src/middleware/errors.js), заменив на реально работающее правило (Express error handler требует 4 аргумента — настроить `no-unused-vars` с `argsIgnorePattern: 'next'`).
6. Прогнать `format` по всему проекту: 61 строка >120, 7 >160, смешанные кавычки.
7. Проверить, что форматирование не изменило поведение: полный прогон тестов.

### Не входит

- Исправление мёртвого кода (этап 1).
- Любые изменения логики.
- CI.

### Приёмка

- `npm run format:check` и `npm run lint` проходят.
- Тесты и покрытие не изменились (кроме форматирования).
- Диффы этапа 0 — только стиль/конфиги; отдельный коммит.

**Риск:** большой шумный diff. Смягчение: этап 0 делать первым и отдельно, чтобы этапы 1–2 не конфликтовали.

---

## 4. Этап 1. Мёртвый код и лишняя API-поверхность

### Задачи

| Файл | Действие |
| --- | --- |
| [src/services/days.js](src/services/days.js#L9) | убрать импорт `isPastDay` |
| [src/domain/time.js](src/domain/time.js#L128) | удалить неиспользуемую `isPastDay` |
| [src/app.js](src/app.js#L33) | убрать неиспользуемый параметр `events`; синхронизировать `server.js` и `test/helpers/server.js` |
| [src/services/series.js](src/services/series.js#L29) | убрать неиспользуемое свойство `toView`; при желании перестать экспортировать `toSeriesView` |
| [public/lib/dates.js](public/lib/dates.js#L48) | удалить `formatShort`; `isDate` оставить внутренней |
| [public/lib/stats-view.js](public/lib/stats-view.js#L9) | перестать экспортировать `stat` |
| [public/lib/state.js](public/lib/state.js#L121) | удалить ветку `admin/setError` |
| [public/lib/state.js](public/lib/state.js#L98) | удалить `profile/clear` и тест на неё, либо оставить с комментарием — рекомендуется удалить |
| [public/app.js](public/app.js#L43) | убрать `nav.settings` из объекта nav |
| [public/lib/day-view.js](public/lib/day-view.js#L333) | убрать `elements` из возвращаемого объекта |
| [public/lib/api.js](public/lib/api.js#L107) | удалить `getWeek` и `updateSeries`, если UI-фича не планируется в ближайших итерациях; удалить соответствующие unit-тесты и fake-метод |
| [test/helpers/dom.js](test/helpers/dom.js#L25) | удалить `memoryStorage` и `makeTask` |
| `test/helpers/fake-api.js` | удалить неиспользуемый `getWeek` |
| [public/styles.css](public/styles.css#L99) | удалить `.panel`, `.footer`, `.edit-input`, `.is-editing` и селекторы `.check:checked` |
| [src/repos/events.js](src/repos/events.js#L8) | удалить неиспользуемый индекс `{ taskId, at }` |
| разные модули | перестать экспортировать константы/функции, используемые только внутри: `MAX_RANGE_DAYS`, `RECURRENCE_TYPES`, `SESSION_COOKIE`, `TOUCH_INTERVAL_MS`, `USERNAME_*`, `DEFAULT_TIMEZONE`, `toTaskView`, `toWeekView` |
| [src/repos/users.js](src/repos/users.js#L49) | `touchActivity` пока не удалять — решение в этапе 2 |

### Приёмка

- `knip`/ESLint не находят неиспользуемых импортов и экспортов (или список осознанно пуст).
- 266 тестов (или меньше только за счёт удалённых тестов мёртвого кода) зелёные.
- Покрытие не проседает ниже порогов.
- Нет изменений поведения.

**Оценка:** ~1 час.

---

## 5. Этап 2. Дефекты и пограничные случаи

### 2.1. Часовой пояс при создании пользователя админом

Сейчас в [src/auth/service.js](src/auth/service.js#L124) `zone = validateTimeZone(timezone)` вычисляется, но не передаётся в `users.create(...)`. В итоге админ-созданный пользователь всегда UTC, а присланный `timezone` молча игнорируется.

**Решение:** передавать `timezone: zone`; разрешить `timezone` в `POST /api/admin/users` (опционально, по умолчанию UTC), добавить тест. Если решим не поддерживать TZ в админке — удалить валидацию и параметр, но не оставлять «приняли и проигнорировали».

### 2.2. Воскрешение soft-deleted задачи

`loadOwnedInstance` в [src/services/days.js](src/services/days.js#L199) находит и удалённые экземпляры. Если клиент со старым id пришлёт `PATCH { status: "skipped" }`, `skip` перезапишет `deleted` на `skipped`, и задача вернётся.

**Решение:** в `loadOwnedInstance` или в `skip`/`unskip`/`changeProgress` отклонять `status === 'deleted'` как 404 `not_found`. Тест: удалённая задача + PATCH skip → 404, день остаётся пустым.

### 2.3. `lastActivityAt` и «Активность»

`touchActivity` ([src/repos/users.js](src/repos/users.js#L49)) не вызывается; `lastActivityAt` обновляется только при создании и логине, но UI показывает его как «Активность» в админке и профиле.

**Рекомендуемое решение:** убрать поле «Активность» из UI и из ответов `/api/admin/users*` и `/api/me/stats`; удалить `touchActivity`; `lastActivityAt` в БД оставить как историческое поле до следующей очистки. Альтернатива — троттлинг обновления (не более раза в 5 минут на сессию), но это лишние записи; для текущего масштаба не рекомендую.

### 2.4. Тесты конфигурации

Добавить unit-тесты `loadConfig` для ветвей, которые сейчас не покрыты (20% branch):
- отсутствующий/пустой `API_KEY`;
- `PORT` вне диапазона/NaN;
- `SHUTDOWN_TIMEOUT_MS <= 0`/NaN;
- `REGISTRATION_OPEN=false`, `COOKIE_SECURE=true`.

### 2.5. Детерминизм создания пользователя

`users.create` использует `new Date()` вместо инжектированного clock. Для продакшена это ок, для тестов — скрытая зависимость от реального времени. Добавить `at = new Date()` параметр и передавать `clock()` из `authService.register`/`adminCreateUser`; тест с фейковыми часами.

### Приёмка

- Новые тесты на 2.1–2.5.
- `npm test`, покрытие; `lastActivityAt` больше не показывается как активность.
- Поведение API задокументировано в README.

**Оценка:** ~3 часа.

---

## 6. Этап 3. Устранение дублирования

### 3.1. Один резолвер сессии (backend)

[src/middleware/session.js](src/middleware/session.js) и [src/middleware/principal.js](src/middleware/principal.js) независимо делают: cookie → `sessionService.resolve` → `users.findById` → проверка `status` → revoke → Origin. Вынести общий `resolveSessionUser(req)`/`attachSessionUser(req, ctx)`.

- `createSessionAuth.requireUser` использует общий helper.
- `createPrincipalResolver` использует тот же helper для cookie-ветки.
- Тесты на expired session, disabled user, foreign origin остаются зелёными.

### 3.2. Один профиль (backend)

`toProfile` в [src/routes/admin.js](src/routes/admin.js) и сборка объекта в [src/routes/me.js](src/routes/me.js) дублируются. Вынести `toProfileView(user, stats)` в общий модуль, использовать в admin/me. Форма ответа сохраняется.

### 3.3. Паритет дат (frontend/backend)

`public/lib/dates.js` и `src/domain/time.js` дублируют `dayKey`, `todayIn`, `addDays`, `weekdayOf`, `startOfWeek`, `isValidDate`.

Два варианта:
- **A (рекомендую):** parity-тест `test/unit/date-parity.test.js`, который прогоняет одинаковые кейсы через оба модуля (включая границы месяца/года, недели, DST-зоны). Дешевле и не ломает структуру.
- **B:** вынести общий `shared/date-core.js`, импортировать в браузере и Node. Сложнее из-за раздачи статики; можно позже, если дублирование начнёт расходиться.

### 3.4. Реестр SPA-маршрутов (опционально)

Сейчас маршрут задаётся в трёх местах: `public/lib/router.js`, fallback-список в [src/app.js](src/app.js), ссылки в `index.html`. Каждый новый экран требует синхронных правок. Варианты:
- вынести список в общий manifest (JSON/JS), использовать в router и fallback;
- или заменить список fallback на общий SPA-handler для GET не-`/api` путей (аккуратно с 404 API);
- минимум — добавить тест, который проверяет, что все клиентские маршруты отдают shell.

### Приёмка

- Нет дублирующей логики резолва/профиля/дат (или есть parity-тест).
- Тесты зелёные; поведение не изменилось.

**Оценка:** ~4 часа (3.4 опционально +1–2 ч).

---

## 7. Этап 4. Производительность статистики и данные

### 4.1. N+1 в админке

`stats.forUsers` ([src/stats.js](src/stats.js#L150)) последовательно на каждого пользователя делает:
`days.summaries`, `series.countActive`, `days.countClosed`, `weeklyForUser` → `materializeWeeks` → `weeks.findRange`.
Для 100 пользователей это сотни запросов и upsert'ов; GET админки может быть медленным.

**Шаги:**
1. Замерить текущую latency на 50–100 тестовых пользователях (отдельный скрипт/бенч).
2. Быстрый шаг: параллелить `forUsers` с ограничением конкурентности (например, 5) — меньше latency без изменения схемы.
3. Основной шаг: батчевые методы репозиториев:
   - `days.summariesForUsers(userIds, from, to)` — одна агрегация с `$match userId in [...]` и `$group` по `userId/date`;
   - `series.countActiveForUsers(userIds)`;
   - `days.countClosedForUsers(userIds)`;
   - `weeks.findRangeForUsers(userIds, fromWeek, toWeek)`;
   - материализация недель одним bulkWrite для всех пользователей.
4. Сравнить latency до/после; зафиксировать в PR.

### 4.2. GET не должен писать

`weeklyForUser` при открытии админки/профиля материализует недельные цели на 8 недель. Это side-effect GET-запроса.

Варианты:
- перенести материализацию в момент открытия недели/дня (уже есть) и считать статистику по существующим `week_instances` — тогда пропущенные недели не попадут в знаменатель;
- материализовать лениво только для активных weekly-серий и только при реальном запросе статистики, но кэшировать результат;
- оставить как есть, но задокументировать side-effect.

Рекомендую: считать `weeklyClosedPct` по существующим экземплярам и не писать на GET; если нужна полная история — отдельный job/эндпоинт.

### 4.3. Индексы и retention

- Добавить `task_series { userId: 1, createdAt: -1 }` для `listForUser`.
- Удалить `task_events { taskId, at }` (см. этап 1).
- Для `task_events` добавить TTL (например, 180 дней) или задокументировать рост. **Не** ставить TTL на `deleted` day instances: они нужны для unique-индекса, иначе материализация воскресит удалённую задачу. Для очистки deleted нужен отдельный tombstone-механизм — отдельная задача.
- Проверить `explain()` для основных запросов (`days.summaries`, `weeks.findRange`, `series.activeForUser`).

### 4.4. Мелкое

- `getDay` делает `series.findByIds` ради `recurrenceType`; можно кэшировать/встроить снимок в instance, но не обязательно.
- Events пишутся на каждый прогресс — ожидаемо; TTL решает рост.
- Mongo-порт в Compose открыт наружу — для production убрать/задокументировать.

### Приёмка

- Бенч админки на 100 пользователях заметно быстрее (цель: не хуже ~1–2 с локально; зафиксировать цифры).
- `GET /api/admin/users` не пишет в БД (если выбран вариант 4.2).
- Индексы и TTL проверены `explain()`/тестами.

**Оценка:** ~5–6 часов.

---

## 8. Этап 5. Декомпозиция фронтенда

`public/app.js` — 543 строки, смешаны: bootstrap, nav, router, auth, day, admin, profile, формы, обработчики. Это главный архитектурный долг фронтенда.

### Шаги

1. Выделить `public/lib/nav.js` (renderNav, logout).
2. Выделить `public/screens/auth.js`, `day.js`, `admin.js`, `profile.js`; каждый экспортирует `show/load/render` и получает зависимости (`client`, `store`, `dispatch`, `router`).
3. `app.js` оставить как composition root: boot, router, guards, wiring.
4. Перемещать по одному экрану, после каждого — полный прогон UI-тестов.
5. Не менять разметку/поведение; только структуру.

### Приёмка

- `public/app.js` < ~150 строк.
- UI-тесты 47+ зелёные; новых багов нет.
- Нет циклических импортов.

**Оценка:** ~4–5 часов.

---

## 9. Этап 6. Закрытие пробелов в тестах

Не гнаться за 100%, а закрыть ветви, которые действительно могут сломаться:

| Зона | Сейчас | Что добавить |
| --- | ---: | --- |
| `src/config.js` | 20% branch | тесты валидации env (см. 2.4) |
| `public/lib/api.js` | 63.8% branch | network error, non-JSON error payload, 204, 500 без тела |
| `public/lib/profile-view.js` | 66.7% branch | `timezone: null`, пустые поля |
| `public/lib/router.js` | 71.4% funcs | неизвестный route, popstate, ссылки без `data-nav` |
| репозитории | 72–78% branch | duplicate-key ветви `upsertMany` (день/неделя), `asObjectId` null |
| `stats.js` | 91.9% branch | пустые недели, `weeklyStreak` через год |
| UI | — | ошибка `/api/me/stats`, редирект чужого id при админе (уже есть?), самоудаление/недоступность |

Также:
- удалить мёртвые test helpers (`makeTask`, `memoryStorage`) — уже в этапе 1;
- заменить длинные фикстуры на билдеры там, где это реально читается хуже;
- не добавлять тесты ради цифры: покрытие — следствие, а не цель.

### Приёмка

- Coverage branches не ниже 87–88% (обсудить после этапа 2/4).
- Новые тесты проверяют поведение, а не строки.

**Оценка:** ~2 часа.

---

## 10. Порядок выполнения и точки остановки

Рекомендуемая последовательность:

```
0 → 1 → 2 → (3 или 4) → (5) → 6
```

- **0–1** — безопасная гигиена, можно сделать за один заход.
- **2** — реальные дефекты; после него код можно считать «честным».
- **3 и 4** — независимы; если важнее админка — сначала 4, если чистота — 3.
- **5** — крупный, но изолированный рефакторинг; делать после 3, чтобы не тащить дубли в новые модули.
- **6** — можно параллельно, но лучше после 2 и 4, когда поведение стабилизировалось.

**После каждого этапа:** `npm test`, `npm run test:coverage`, обновить README/план, отдельный коммит. Для этапов 0 и 5 — убедиться, что diff не содержит поведенческих изменений.

---

## 11. Что осознанно не входит

- B1 (DST/` :30/:45`) — закрыт 2026-11-26.
- C1 (CI) — в [plan-release.md](plan-release.md).
- C3 (Playwright) — общий E2E отклонён; mobile layout-тесты разрешены точечно ([plan-mobile.md](plan-mobile.md)).
- Новые продуктовые фичи (месячная сетка, напоминания, перенос задач).
- Полная типизация/TypeScript. Backend-часть закрыта 2026-12-14 — [plan-typescript.md](plan-typescript.md); фронтенд остаётся на JS.
- Миграции схемы: текущая стратегия — `db:wipe`; отдельный проект при необходимости.
- Замена Express/Mongo/vanilla JS.

---

## 12. Критерий успеха плана

1. `npm run format:check` и `npm run lint` проходят; нет неиспользуемых импортов/экспортов.
2. Нет перечисленного мёртвого кода и CSS-блоков.
3. Закрыты дефекты: TZ админ-пользователей, воскрешение deleted, честный `lastActivityAt` (или поле убрано).
4. Дублирование сессии/профиля/дат устранено или покрыто parity-тестами.
5. Админ-статистика не делает N+1 и не пишет на GET (или это осознанно задокументировано).
6. `public/app.js` декомпозирован.
7. Тесты и покрытие не деградировали; README актуален.


---

## Статус выполнения

| Этап | Статус | Что сделано |
| --- | --- | --- |
| 0 | **выполнено** | `.editorconfig`, Prettier, ESLint flat config, скрипты `lint`/`format`/`format:check`; весь код отформатирован |
| 1 | **выполнено** | удалён мёртвый код, CSS-блоки, test helpers, лишние экспорты и клиентские методы; `events`-параметр убран |
| 2 | **выполнено** | TZ админ-пользователей, защита от воскрешения deleted, `lastActivityAt` убран из UI/API, `touchActivity` удалён, `users.create` принимает часы, тесты конфига |
| 3 | **выполнено** | общий `resolveSessionUser`, общий `toProfileView`/`toSelfProfileView`, parity-тесты дат; реестр SPA-маршрутов (3.4) оставлен опциональным |
| 4 | **выполнено** | батчевые агрегации (`summariesForUsers`, `countClosedForUsers`, `countActiveForUsers`, `findRangeForUsers`); `/api/admin/users` больше не материализует недельные цели на GET; индексы и TTL событий (180 дней); тест на отсутствие записи |
| 5 | **выполнено** | `public/app.js` — composition root (~168 строк); навигация в `lib/nav.js`, экраны в `public/screens/{auth,day,profile,self,admin}.js`; обработчики регистрируются фабриками, без module-level listeners |
| 6 | **выполнено** | тесты config/API/router/profile/auth, duplicate-key и non-duplicate bulk upsert; покрытие ветвей 88.4% |

Проверки после этапов 0–6: **334 тестов**, покрытие **98.83 / 87.98 / 97.08**, `npm run lint` и `npm run format:check` зелёные. Реестр SPA-маршрутов и tombstone-коллекция остаются необязательными.

### Уточнение по 4.2

Статистика теперь **read-only**: недельные цели считаются по уже существующим `week_instances`, без материализации на GET. Это осознанно меняет знаменатель `weeklyClosedPct`: недели, которые пользователь ни разу не открывал, не считаются «запланированными». Если понадобится полная история — отдельный job/эндпоинт.



---

## Пост-план: опциональные пункты

Сделано после этапов 0–6:

- **Wildcard SPA fallback:** явный список путей заменён общим GET-handler’ом, который отдаёт shell для не-API и не-asset запросов. Новые deep links больше не требуют правки fallback.
- **Очистка soft-deleted:** при остановке серии удаляются её `deleted`-tombstones (`days.purgeDeleted`), resurrection невозможен, так как stopped-серия не материализуется.
- **DST и `:30/:45`:** добавлены unit- и API-тесты для переходов US/EU DST, `Asia/Kolkata`, `Asia/Kathmandu`, `Australia/Adelaide`, `Australia/Lord_Howe`, `Pacific/Kiritimati`, `Etc/GMT+12`.

CI реализован и зелёный (2026-11-26, [plan-ci.md](plan-ci.md)); остаётся branch protection. Manifest маршрутов и tombstone-коллекция признаны избыточными для текущего масштаба.
