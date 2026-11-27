# План: админ-календарь, гигиена тестов, покрытие, билдеры

Статус: **выполнено** (B2, B3, C2, C4). B1 закрыт позже (DST-тесты). C1 перенесён в [plan-release.md](plan-release.md). C3 ограниченно переоткрыт для mobile layout — [plan-mobile.md](plan-mobile.md).

> **Обновление 2026-11-25.** C3 (Playwright) был отклонён в этой итерации. Для мобильной адаптации согласовано ограниченное переоткрытие (devDependency, только `test/e2e`, без CI) и реализовано — см. [plan-mobile.md](plan-mobile.md).

---

## 1. Зафиксированные решения

| Вопрос | Решение |
| --- | --- |
| Где календарь в админке | Секция в карточке `/admin/users/:id`; выбранный день в query `?date=YYYY-MM-DD` |
| Состав календаря | Полный read-only: полоса недели, список дня, недельные цели, переходы по неделям |
| Пороги покрытия | Отдельный `npm run test:coverage`: 95% строк / 85% ветвей / 90% функций |
| Схема пользователя в тестах | Обязательные поля + запрет `passwordHash`, без полного списка ключей |
| B1 (DST) | **Закрыто** 2026-11-26: unit/API-тесты переходов и зон `:30/:45` |
| C1 (CI) | **Перенесено** в [plan-release.md](plan-release.md), этап 2 |
| C3 (Playwright) | **Ограниченно разрешён** 2026-11-25 только для мобильных layout-тестов (`test/e2e`); остальной E2E отклонён |

---

## 2. Границы

**В рамках:** B2 (админ-календарь), B3 (точечная гигиена тестов), C2 (пороги), C4 (общие билдеры).

**Не входит:** новые продуктовые фичи, изменения API дней (он готов), DST-тесты, CI, браузерные E2E, месячная сетка.

---

## 3. B2. Read-only календарь в админке

### 3.1. UX

В карточке пользователя после метрик появляется секция «Календарь»:

- **Полоса недели** Пн–Вс: число, состояние дня (закрыт / есть незакрытые / пусто), выбранный день, сегодняшний день акцентом.
- **Стрелки** «предыдущая/следующая неделя» и кнопка «Сегодня» (сегодня — в часовом поясе **пользователя**, не админа).
- **Шапка дня**: дата в TZ пользователя, состояние («день закрыт» / «осталось N» / «нет заданий»), подпись `Asia/Saigon · только просмотр`.
- **Список дня**: название, `1/2` для счётчиков, отметка «выполнено»/«пропущено». **Никаких** `+`/`−`, «Пропустить», «Остановить».
- **Недельные цели**: статус «сделано на неделе» / «цель недели», без чекбоксов.
- **URL**: `?date=YYYY-MM-DD` отражает выбранный день. Переход по неделям/дням обновляет query через `history.pushState`; «назад/вперёд» работают.
- **Дефолт**: если query нет или дата невалидна — «сегодня» пользователя (клиентский `todayIn(user.timezone)`).
- **Состояния**: загрузка, пустой день, ошибка загрузки (в `#admin-status`), неизвестный пользователь (404 от API).

### 3.2. API и данные

Новые серверные эндпоинты **не нужны** — используем готовые:

- `GET /api/admin/users/:id` — профиль + статистика + `timezone`;
- `GET /api/admin/users/:id/days?from&to` — summary недели;
- `GET /api/admin/users/:id/days/:date` — день (`editable:false`, `readOnly:true`);
- `GET /api/admin/users/:id/weeks/:week` — недельные цели.

Клиент получает три метода: `admin.getUserDay(id, date)`, `admin.getUserDays(id, from, to)`, `admin.getUserWeek(id, week)`.

### 3.3. Архитектура

1. **Вынести чистый рендер из `day-view.js`** в `public/lib/day-render.js`:
   - `renderWeekStrip(doc, { weekDays, selected, today, hrefFor })` — `hrefFor(date)` позволяет пользователю строить `/day/:date`, админу — `?date=`;
   - `renderTaskList(doc, { tasks, readOnly })`;
   - `renderWeeklyGoals(doc, { goals, readOnly })`;
   - `renderDayHeader(doc, { date, summary, isClosed })`.
   `day-view.js` использует их с обработчиками; `admin-view.js` — с `readOnly: true`.
2. **Срез `admin`**: добавить `calendar: { date, weekDays, week, goals, day }`; действия `admin/calendarLoading`, `admin/calendarLoaded`, `admin/calendarFailed`.
3. **Роутинг**: `matchRoute` уже игнорирует query. `renderRoute` читает `new URL(win.location.href).searchParams.get('date')`; `router.navigate('/admin/users/:id?date=…')` обновляет query. Для локальных переходов — `replace` при выборе дня, `push` при смене недели.
4. **Инъекция времени**: `mountApp({ now = () => new Date() })`, чтобы тест дефолтной даты был детерминированным (сейчас `todayIn` берёт реальные часы).
5. **Загрузка карточки**: параллельно `getUser`, `getUserDay`, `getUserDays(week)`, `getUserWeek(week)`; ошибка любого запроса — в `admin-status`, без падения остальных секций (метрики можно показать).

### 3.4. Тесты B2 (~10)

- карточка показывает полосу, день и недельные цели;
- в календаре нет ни одной кнопки `[data-action]`;
- переключение недели обновляет `?date=` и грузит следующий диапазон;
- «Сегодня» возвращает к `today` пользователя (фиксированные часы + TZ `Asia/Saigon`);
- невалидный `?date=` → дефолт;
- пустой день;
- недельные цели отображаются read-only;
- ошибка API → сообщение;
- регулярный пользователь не попадает в карточку (уже есть);
- сервисный ключ не участвует в UI.

### 3.5. Файлы

`public/lib/api.js`, `public/lib/day-render.js` (новый), `public/lib/day-view.js`, `public/lib/admin-view.js`, `public/lib/state.js`, `public/app.js`, `public/index.html` (контейнер календаря в карточке), `public/styles.css`, `test/integration/ui.test.js`, возможно `test/unit/day-render.test.js`.

**Оценка:** 3–4 часа.

---

## 4. B3. Гигиена тестов

Точечные правки, без изменения покрытия:

| Место | Сейчас | Станет |
| --- | --- | --- |
| `credentials.test.js:49` | `assert.match(message, /3/)` | проверка `field: 'username'` и `code` |
| `days.test.js:225` | `eventCount >= 3` | точные типы `progress/completed/reopened` по порядку |
| `days.test.js:508,519` | `assert.ok(id)` | `assert.match(id, /^[0-9a-f]{24}$/)` |
| `unit/tokens.test.js` | «entropy», но проверяется длина | переименовать в «length and charset» либо реально оценить энтропию |
| `static.test.js` | дублирует health и JSON-404 | оставить уникальное: SPA-fallback, cache, MIME |
| `integration/ui.test.js` | `settle()` — два фиксированных тика | `flushUntil(predicate)` с polling и таймаутом |
| `admin.test.js` | полный список ключей пользователя | обязательные поля + отсутствие `passwordHash` |

**Приёмка:** нет `assert.match` на текст ошибки, кроме мест, где текст — контракт; нет `>=` вместо точного значения; `settle` удалён; 220 тестов зелёные.

**Оценка:** ~1 час.

---

## 5. C2. Пороги покрытия

1. Новый скрипт в `package.json`:

```json
"test:coverage": "node --env-file-if-exists=.env --test --experimental-test-coverage --test-coverage-lines=95 --test-coverage-branches=85 --test-coverage-functions=90 \"test/**/*.test.js\""
```

2. `npm test` остаётся быстрым и без покрытия.
3. README: раздел «Tests» дополняется командой и текущими цифрами (96.8/85.5/94.3).
4. Проверка: скрипт зелёный на текущем коде; искусственное удаление теста/ветки валит его.
5. Node не умеет per-file пороги — фиксируем только глобальные.

**Оценка:** ~30 минут.

---

## 6. C4. Общие тестовые билдеры

### 6.1. Структура

```
test/helpers/
  server.js      Mongo + репозитории + сервисы + app + reset/close + фикстуры
  clock.js       now/set/advance
  fixtures.js    пользователи, серии, экземпляры, makeTask/makeDay/makeWeek
  fake-api.js    вынести из ui.test.js
  dom.js         + flushUntil
```

### 6.2. Контракт `createTestServer`

```js
const server = await createTestServer({ dbName: 'days_test', start: '2026-11-22T12:00:00Z' });
// server.skipReason — если Mongo недоступна (учитывает REQUIRE_DB=1)
// server.app, server.db, server.clock, server.repos/services
// server.reset() — очистить коллекции и вернуть часы
// server.close() — dropDatabase + client.close
// server.createUser(username, { role, timezone, createdAt })
// server.loginAs(username) → supertest agent
// server.seedSeries(user, overrides), seedDayInstance(...), seedWeekInstance(...)
```

`probeMongo` — единственное место, где обрабатывается `REQUIRE_DB`; из тестов уходят четыре копии `try/catch` и `skipReason`.

`TEST_COLLECTIONS` — локальный список в helper (не импорт продового `WIPE_COLLECTIONS`).

### 6.3. Миграция

1. **Пилот:** `days.test.js` → helper. Прогнать все тесты, сверить поведение.
2. **Auth/admin:** убрать дублирующий сетап, локальные `createUser`/`login`, заменить на методы server.
3. **UI:** вынести `createApi` и фикстуры в `helpers/fake-api.js`; заменить `settle` на `flushUntil`; перевести `ui.test.js`.
4. **Зачистка:** `connectMongo`, `ensureIndexes`, `createApp`, fast-пароли — только в helper (grep-проверка). `static.test.js` и `errors.test.js` остаются независимыми.

### 6.4. Приёмка

- 220 тестов (плюс новые B2) зелёные; состав кейсов не меняется.
- Сетап интеграционного файла ≤ 15 строк.
- Изоляция: своя БД на файл, `reset()` в `beforeEach`, `dropDatabase` в `after`.
- Без Mongo — один понятный `skipReason`, никаких TypeError.
- Время прогона не растёт (> 2.5 с — повод проверить).

**Оценка:** 2–3 часа.

---

## 7. Порядок и зависимости

| Шаг | Зависит от | Оценка |
| --- | --- | --- |
| B2 админ-календарь | — | 3–4 ч |
| B3 гигиена | — | 1 ч |
| C2 покрытие | B3 | 0.5 ч |
| C4 билдеры | B2, B3 | 2–3 ч |

B2 делаем первым, потому что это единственная фича; его UI-тесты временно пишутся на текущем inline-fake, а C4 затем выносит fake и фикстуры. Альтернатива — начать с C4 и писать B2 сразу на билдерах; выбрано «B2 → C4», чтобы не блокировать фичу рефакторингом тестов.

---

## 8. Отложено и отклонено (фиксируем в документации)

- **B1 (DST и зоны `:30/:45`)** — **закрыто 2026-11-26**: добавлены unit/API-тесты переходов и нецелых зон.
- **C1 (CI с Mongo)** — перенесено в [plan-release.md](plan-release.md); `REQUIRE_DB=1` работает.
- **C3 (Playwright)** — общий E2E отклонён, но 2026-11-25 согласовано ограниченное исключение для мобильных layout-тестов (`test/e2e`, без CI) — [plan-mobile.md](plan-mobile.md).

README roadmap обновлён: B1 закрыт, C1 перенесён в plan-release, C3 ограниченно разрешён для mobile layout; месячная сетка и напоминания остаются идеями.

---

## 9. Definition of Done

1. Админ открывает карточку пользователя и видит его календарь за любую неделю; URL `?date=` шарится, «назад/вперёд» работают.
2. В календаре нет ни одного элемента изменения; API возвращает `readOnly`.
3. Слабые assertion'ы из B3 устранены, `settle` больше нет.
4. `npm run test:coverage` зелёный при порогах 95/85/90.
5. Интеграционные тесты используют общий `createTestServer`; дублирование сетапа убрано.
6. README, `docs/test-audit.md` и этот план отражают фактическое состояние; 220+ тестов зелёные.


---

## Статус: выполнено

Порядок B2 → B3 → C2 → C4 реализован; **314 тестов** (актуально на 2026-11-26), покрытие 99.55 / 88.64 / 97.15 при порогах 95/85/90.

| Шаг | Итог |
| --- | --- |
| B2 | Read-only календарь в карточке админа: полоса недели, день, недельные цели, `?date=` в URL, дефолт по TZ пользователя; 6 новых UI-тестов |
| B3 | Убраны слабые assertion'ы, полный список ключей заменён обязательными полями, `settle` переведён на `flushUntil` с ожиданием in-flight fake-вызовов |
| C2 | `npm run test:coverage` с порогами 95/85/90 |
| C4 | `createTestServer` + clock/fixtures/fake-api; auth/admin/days/UI переведены, дублирующего wiring в тестах нет |

B1 закрыт 2026-11-26; C1 перенесён в plan-release; C3 ограниченно переоткрыт только для мобильных layout-тестов — [plan-mobile.md](plan-mobile.md).
