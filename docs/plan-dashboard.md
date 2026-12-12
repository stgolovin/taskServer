# План: месячная сетка и дашборд статистики

Статус: **дашборд и ревизия календаря реализованы; коммит не сделан**.
Дата плана: 2026-11-28.
Связанные документы: [README.md](../README.md), [plan-mobile.md](plan-mobile.md), [plan-release.md](plan-release.md), [AGENTS.md](../AGENTS.md).

---

## 1. Цель

Добавить в SPA две фичи:

1. **Скрытая месячная сетка** на экране дня. Открывается минималистичной кнопкой-символом, разворачивается под недельной полосой.
2. **Дашборд статистики** на `/users/:id`: KPI, heatmap активности, график закрытых задач, история недельных целей.

## 2. Критерии готовности

- Месяц не ломает недельную полосу и мобильную вёрстку.
- На 320 px ячейки месяца остаются тап-таргетами 44×44 px.
- На мобильных нет горизонтального overflow.
- Дашборд работает без новых runtime-зависимостей.
- Новый GET-эндпоинт дашборда не пишет в MongoDB.
- `npm test`, `npm run test:coverage`, `npm run lint`, `npm run format:check`, `npm run test:mobile` зелёные.
- Docker-образ пересобран, `/health` отвечает.
- README и этот план обновлены фактическим статусом.

## 3. Принятые UX-решения

### Месяц

- Кнопка — символ `▦` в шапке дня; `aria-label`, `title`, `aria-expanded`, `aria-controls`.
- Месяц разворачивается **под недельной полосой**; недельная полоса остаётся.
- Выбор дня ведёт на `/day/YYYY-MM-DD` и сворачивает месяц.
- Повторный клик по кнопке и Escape сворачивают.
- Стрелки `‹ ›` листают месяцы; «Сегодня» ведёт на текущий день.
- Сетка показывается на всех ширинах; на 320 px — full-bleed, 7 колонок по 44 px.
- Дни показывают номер и точку состояния; выбранный/сегодняшний день выделены.

### Дашборд

- Только на `/users/:id`; `/admin/users/:id` не меняем.
- Периоды фиксированные: **12 недель** heatmap, **30 дней** график.
- KPI — существующий `renderStatsGrid`.
- Heatmap не кликабельная: это визуализация, а не набор тап-таргетов.
- График — SVG без chart-библиотек.
- Недельные цели — CSS-полосы за 12 недель.

## 4. Соответствие AGENTS

### 4.1. TDD

Порядок строго «красный тест → реализация»:

1. Тесты дат и reducer месяца → падают.
2. Реализация `public/lib/dates.js`, `public/lib/state.js`.
3. UI-тесты месяца → падают.
4. HTML/CSS + `month-view.js` + интеграция `day-view`.
5. API/сервисные тесты дашборда → падают.
6. `stats.historyForUser` + `GET /api/me/dashboard`.
7. UI-тесты дашборда → падают.
8. `dashboard-view.js` + `profile-view`.
9. E2E-геометрия и визуальная проверка.

### 4.2. Журнал решений

- Этот файл — журнал решений по фиче.
- Старые планы не переписываются; при необходимости добавляется статус/раздел.
- После реализации сюда добавляется «Фактический статус» с коммитами и результатами.

### 4.3. Тестовые конвенции

- Время только через инжектированный `clock`; без `Date.now()`/`new Date()` в проверках.
- API-тесты — с реальной MongoDB, каждый файл со своей БД.
- UI-тесты — jsdom + `test/helpers/fake-api.js`.
- E2E — только геометрия/видимость; API перехватывается `page.route`.
- `fake-api` и `e2e/support` обновляются до включения новых вызовов.
- Не использовать `sleep`; для UI — `flushUntil`.

## 5. Месячная сетка

### 5.1. Разметка

В [public/index.html](../public/index.html):

- после `#week-strip` — `<div id="month-panel" class="month-panel" hidden></div>`;
- в шапку дня — кнопка:
  ```html
  <button id="month-toggle" class="month-toggle" type="button"
          aria-label="Показать месяц" title="Показать месяц"
          aria-expanded="false" aria-controls="month-panel">
    <span aria-hidden="true">▦</span>
  </button>
  ```

### 5.2. Даты и состояние

В [public/lib/dates.js](../public/lib/dates.js):

- `startOfMonth(date)`;
- `endOfMonth(date)`;
- `addMonths(date, amount)`;
- `formatMonth(date)` — «ноябрь 2026».

В [public/lib/state.js](../public/lib/state.js), в `initialDay`:

```js
month: {
  open: false,
  start: null,
  days: [],
  loading: false,
  error: null,
}
```

Экшены:

- `day/monthOpen`;
- `day/monthLoadStarted`;
- `day/monthLoaded`;
- `day/monthLoadFailed`;
- `day/monthClosed`.

`day/loadStarted` закрывает месяц при переходе на другой день. Загрузка месяца использует отдельные экшены и не вызывает `day/loadStarted`.

### 5.3. Загрузка

В [public/screens/day.js](../public/screens/day.js):

- `toggleMonth()`:
  - открыт → закрыть;
  - закрыт → месяц выбранного дня (`state.day.date`), `monthLoadStarted`, `client.days.getRange(start, end)`, `monthLoaded`;
- `navigateMonth(step)` — `addMonths(start, step)` и повторная загрузка;
- ошибка — `monthLoadFailed`, панель остаётся открытой с `role="alert"`.

Используется существующий `GET /api/days?from&to`. Это **осознанно** использует текущую ленивую материализацию диапазона; лимит 62 дня, месяц помещается. Запрет AGENTS на запись относится к stats GET, а не к day range.

### 5.4. Рендер

Новый `public/lib/month-view.js`:

- `renderMonthPanel(doc, { monthStart, days, selected, today, loading, error })`;
- тулбар: `‹`, месяц, `›`, «Сегодня»;
- строка `Пн…Вс`;
- сетка 7 колонок, ведущие пустые ячейки;
- день — `<a href="/day/date" data-nav>` с номером и точкой;
- классы `is-today`, `is-selected`, `is-closed`, `is-open`, `is-empty`;
- `aria-label` дня: дата + состояние;
- loading — `aria-busy`; error — `role="alert"`.

В [public/lib/day-view.js](../public/lib/day-view.js):

- получить `#month-toggle` и `#month-panel`;
- слушать toggle и `[data-month-step]`;
- обновлять `aria-expanded`, `hidden`, содержимое в `render(state)`;
- Escape закрывает;
- выбор дня закрывает панель через `day/loadStarted`.

### 5.5. CSS

В [public/styles.css](../public/styles.css):

- `.month-toggle` — минимальная кнопка, 44×44 на мобильных;
- `.month-panel` — границы/отступы;
- `.month-grid`/`.month-weekdays` — 7 колонок;
- на ≤34rem:
  - full-bleed: `margin-inline: calc(-1 * var(--shell-pad))`;
  - `grid-template-columns: repeat(7, minmax(44px, 1fr))`;
  - `gap: 2px`, `min-height: 44px`;
  - без горизонтального overflow страницы.

### 5.6. Тесты месяца

- `test/unit/dates.test.js`: месячные хелперы, декабрь→январь, февраль.
- `test/unit/state.test.js`: month-экшены; закрытие при `day/loadStarted`.
- `test/integration/ui.test.js`:
  - месяц скрыт изначально;
  - клик открывает и вызывает `getRange` за нужный диапазон;
  - 7 колонок, today/selected;
  - стрелки меняют месяц;
  - выбор дня ведёт на `/day/...` и закрывает;
  - Escape закрывает;
  - loading/error.
- `test/e2e/month.spec.js`:
  - кнопка 44×44 на mobile;
  - открытие на 320/390/1280 без overflow;
  - ячейки месяца ≥44×44;
  - выбор дня открывает день.

## 6. Дашборд

### 6.1. API

`GET /api/me/dashboard` — только cookie-сессия, без service key.

Ответ:

```json
{
  "data": {
    "user": { "id": "...", "username": "alice" },
    "stats": { "totalTasks": 3, "streakDays": 4 },
    "activity": {
      "today": "2026-11-28",
      "days": [
        { "date": "2026-09-07", "total": 3, "closed": 2, "skipped": 0, "open": 1, "status": "open" }
      ],
      "weeks": [
        { "week": "2026-W36", "start": "2026-08-31", "end": "2026-09-06", "total": 2, "closed": 2, "open": 0, "status": "closed" }
      ]
    }
  }
}
```

- `days`: 84 дня — от понедельника 11 недель назад до воскресенья текущей недели.
- `weeks`: 12 ISO-недель, включая текущую.
- `status`: `empty | open | closed`; closed = есть задачи и `open === 0` (skipped не блокирует закрытие).
- `today` — для приглушения будущих дней.

### 6.2. `stats.historyForUser`

В [src/stats.js](../src/stats.js):

```js
async historyForUser(user)
```

- `clock()` → `todayIn(user.timezone)`.
- `currentMonday = weekStart(weekKey(today))`.
- `from = currentMonday - 11 недель`, `to = currentMonday + 6`.
- 12 week keys.
- Запросы:
  - `days.summariesForUsers([user._id], from, to)`;
  - `weeks.findRangeForUsers([user._id], oldestWeek, currentWeek)`.
- Не вызывать `dayService.getRange`, не материализовать.
- Переиспользовать общую логику статусов/skipped с `userStats`.
- `stats.forUsers` не меняется.

### 6.3. Route

В [src/routes/me.js](../src/routes/me.js):

- `GET /dashboard`;
- `Promise.all([stats.forUsers([req.user]), stats.historyForUser(req.user)])`;
- ответ `{ ...toSelfProfileView(...), activity }`.

Существующий `/api/me/stats` не меняется.

### 6.4. Клиент и состояние

- [public/lib/api.js](../public/lib/api.js): `me.dashboard()`.
- [public/lib/state.js](../public/lib/state.js): `initialProfile.activity = null`; `profile/loaded` принимает `activity`.
- [public/screens/self.js](../public/screens/self.js): `load()` вызывает `client.me.dashboard()`.

### 6.5. UI

Новый `public/lib/dashboard-view.js`:

1. **KPI** — существующий `renderStatsGrid`.
2. **Heatmap 12 недель** — 12 колонок × 7 дней, подписи месяцев/дней, будущее приглушено, non-interactive, `aria-label`/`title`.
3. **График 30 дней** — SVG-столбики закрытых задач, `role="img"` + текстовое описание.
4. **Недельные цели** — 12 недель, CSS-полосы, closed/open/empty, проценты.

В [public/lib/profile-view.js](../public/lib/profile-view.js):

- `renderSelfProfile(doc, { user, stats, activity })`;
- после header/KPI: «Активность», «Закрытые задачи», «Недельные цели»;
- пустые данные — «Пока нет данных».

### 6.6. Стили

В [public/styles.css](../public/styles.css):

- `.dashboard-section`, `.dashboard-title`;
- `.heatmap-*`;
- `.daily-chart` — SVG max-width 100%;
- `.week-bars`, `.week-bar`;
- без overflow на мобильных;
- сохранить zen-стиль.

### 6.7. Тесты дашборда

- `test/unit/stats.test.js`: 84/12, статусы, недельные агрегаты, пустые данные.
- `test/me.test.js`:
  - 401 без сессии;
  - service key не работает;
  - shape;
  - 84 дня, 12 недель;
  - первый день — понедельник, последний — воскресенье;
  - foreign userId игнорируется;
  - GET не создаёт новые `day_instances` (count до/после).
- `test/unit/api.test.js`: `me.dashboard()`.
- `test/unit/state.test.js`: activity в profile reducer.
- `test/integration/ui.test.js`: dashboard вместо stats; heatmap/график/недельные бары; нет `[data-action]`; ошибка.
- `test/e2e`: self без overflow на 320/390/1280; видимость heatmap/графика; mock `/api/me/dashboard`.

## 7. Файлы

**Изменяются:**

- `public/index.html`
- `public/lib/dates.js`
- `public/lib/state.js`
- `public/screens/day.js`
- `public/lib/day-view.js`
- `public/styles.css`
- `public/lib/api.js`
- `public/screens/self.js`
- `public/lib/profile-view.js`
- `src/stats.js`
- `src/routes/me.js`
- `test/unit/dates.test.js`
- `test/unit/state.test.js`
- `test/unit/stats.test.js`
- `test/unit/api.test.js`
- `test/me.test.js`
- `test/integration/ui.test.js`
- `test/helpers/fake-api.js`
- `test/e2e/support.js`
- `test/e2e/fixtures.js`
- `README.md`
- `AGENTS.md`

**Новые:**

- `public/lib/month-view.js`
- `public/lib/dashboard-view.js`
- `test/e2e/month.spec.js`
- `test/e2e/dashboard.spec.js`
- `test/unit/stats-history.test.js`
- `docs/plan-dashboard.md` (этот файл)

## 8. DoD и команды

- [x] `npm test`
- [x] `npm run test:coverage` — не ниже 95/85/90
- [x] `npm run lint`
- [x] `npm run format:check`
- [x] `npm run test:mobile` — UI/вёрстка меняются
- [x] Визуальная проверка 320/390/1280 (скриншот/headless)
- [x] Docker-образ пересобран; `/health` — ok
- [x] README: новый endpoint и поведение месяца/дашборда
- [x] AGENTS: ссылка на этот план в разделе архитектурных решений
- [x] В этот файл добавлен фактический статус

## 9. Риски

| Риск | Решение |
|---|---|
| Месяц не помещается на 320 px | full-bleed 7×44 + gap 2px; e2e |
| GET месяца материализует дни | осознанно; записано в этом плане |
| Дашборд дублирует запросы stats | 2 запроса только на self; позже можно объединить |
| SVG ломает jsdom | тестировать структуру/атрибуты, не пиксели |
| Heatmap как тап-таргет | non-interactive |
| Новый endpoint ломает mock API | обновить fake-api/e2e до UI |

## 10. Вне scope

- переключатель периодов 30/90 и 8/12 недель;
- дашборд в `/admin/users/:id`;
- кликабельные heatmap-ячейки;
- chart-библиотеки;
- новый backend-кэш;
- изменение `/api/me/stats`.


---

## 11. Фактический статус (2026-11-28)

- Месячная сетка: кнопка `▦`, панель под недельной полосой, ленивая загрузка месяца через `/api/days?from&to`, закрытие по выбору дня/Escape.
- Дашборд: `GET /api/me/dashboard`, 84 дня и 12 недель, heatmap, SVG-график за 30 дней, недельные полосы.
- Новый endpoint read-only; тест подтверждает, что число `day_instances` не меняется.
- Node-набор: **334 тестов**, покрытие **98.83 / 87.98 / 97.08**.
- Mobile e2e: **94 passed / 41 skipped** (320/390/1280).
- Изменены: README, AGENTS, компоненты дня/профиля, `src/stats.js`, `src/routes/me.js`, тесты и mock API.
- Docker-образ пересобран; `/` → 200, `/health` → `{"status":"ok","db":"up"}`.
- Осталось: коммит (по отдельной команде).
- **2026-12-12:** закоммичено — дашборд `20763ef`, месячная сетка `bfb73b8`; README и тесты актуализированы.

---

## 12. Ревизия календаря (2026-11-28)

Статус: **реализовано (2026-11-28)**.
Эта ревизия отменяет часть §11 только в отношении календаря; дашборд из §11 остаётся принятым.

### 12.1. Решения

- Месяц **заменяет недельную полосу**, а не раскрывается под ней.
- Кнопка переключения — ghost-кнопка с тонкой **SVG-сеткой 3×3**, без фона/рамки; в шапке дня справа. *(Уточнено в §12.6: центрированная стрелка down/up.)*
- На экране остаётся **ровно одна кнопка «Сегодня»** — в активном календаре:
  - недельный режим — `.week-today`;
  - месячный режим — `.month-today`.
- Выбор дня ведёт на `/day/YYYY-MM-DD` и возвращает недельный режим.
- Escape и повторный клик по кнопке закрывают месяц.
- Анимацию не добавляем.

### 12.2. Технические границы

- Публичный API **не меняется**.
- Схема данных **не меняется**.
- `GET /api/me/stats` и `GET /api/me/dashboard` не трогаем.
- Месяц использует существующий `GET /api/days?from&to`, который по текущей семантике лениво материализует дни. Это осознанное решение: AGENTS запрещает запись только для **stats GET**, а не для day range.

### 12.3. Файлы ревизии

- `public/index.html` — SVG-иконка вместо `▦`.
- `public/lib/day-view.js` — `hidden` для недели/месяца, aria-label кнопки.
- `public/styles.css` — ghost-кнопка, отступы, 44 px на мобильных.
- `test/integration/ui.test.js` — режим, одна «Сегодня», SVG.
- `test/e2e/month.spec.js` — замена недели, видимость, геометрия.
- `docs/plan-mobile.md` — ревизия мобильного календаря.
- `README.md` — уточнение поведения после реализации.

### 12.4. TDD и DoD

1. Красные jsdom-тесты: неделя скрыта, месяц виден, одна «Сегодня», SVG-кнопка.
2. Красные e2e: замена недели, видимость, 320 px.
3. HTML + day-view + CSS.
4. Полный прогон и визуальная проверка.

Точные проверки:

- [x] `npm test`
- [x] `npm run test:coverage` — не ниже 95/85/90
- [x] `npm run lint`
- [x] `npm run format:check`
- [x] `npm run test:mobile`
- [x] визуальная проверка 320/390/1280
- [x] нет мёртвого кода, новых секретов и незадокументированных изменений API
- [x] Docker-образ пересобран, `/health` — ok
- [x] README и `plan-mobile.md` обновлены фактическим статусом


### 12.5. Факт реализации 2026-11-28

- Месяц полностью заменяет `#week-strip`; выбор дня и Escape возвращают неделю.
- Кнопка в шапке дня — ghost-кнопка с SVG-сеткой 3×3, без фона/рамки, 44 px на мобильных. *(Финал — §12.6.)*
- На экране одна видимая «Сегодня»: в неделе — `.week-today`, в месяце — `.month-today`.
- Node: **334 тестов**, покрытие **98.83 / 87.98 / 97.08**.
- Mobile e2e: **94 passed / 41 skipped**.
- Docker-образ пересобран, `/health` → ok.


### 12.6. Уточнение кнопки (2026-11-28)

- Кнопка переключения перенесена в отдельную центрированную строку между календарём и заголовком дня.
- Внешний вид: ghost-кнопка со стрелкой-chevron; в недельном режиме — вниз, в месячном — вверх (CSS rotate 180°).
- Кнопка остаётся 44×44 на мобильных, без фона и рамки; aria-label меняется на «Показать месяц»/«Показать неделю».
- На экране одна «Сегодня» в активном календаре.
- Итог проверок: 334 node-тестов, coverage 98.83 / 87.98 / 97.08; mobile e2e — 94 passed / 41 skipped.
