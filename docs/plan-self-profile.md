# План: личная страница пользователя `/users/:id` и переименование настроек

Статус: **выполнено**.

---

## 1. Решения

| Вопрос | Решение |
| --- | --- |
| URL личной страницы | `/users/:id` (без `admin`) |
| Кто может открыть | Только владелец id; чужой id → редирект на `/users/<свой-id>` |
| Содержимое | Профиль + статистика; **без календаря** |
| Кнопка «Профиль» | Ведёт на `/users/:id` |
| Текущий `/profile` | Остаётся на месте; заголовок и кнопка переименовываются в «Настройки» |
| Админ | Видит «Админка», «Профиль» (свой), «Настройки»; чужие id в `/users/:id` тоже редиректят на свой |
| API | `GET /api/me/stats` — только своя сессия, без `userId` в запросе |

---

## 2. Границы

**Входит:** новый экран, self-API, роутинг, навигация, переименование настроек, тесты, документация.

**Не входит:** календарь на личной странице, интерактивное редактирование, графики, публичные профили, смена URL `/profile` на `/settings`.

---

## 3. Backend

### 3.1. `GET /api/me/stats`

Ответ:

```json
{
  "data": {
    "user": {
      "id": "…",
      "username": "alice",
      "timezone": "Asia/Saigon",
      "role": "user",
      "status": "active",
      "createdAt": "…",
      "lastLoginAt": "…",
      "lastActivityAt": "…"
    },
    "stats": {
      "totalTasks": 4,
      "plannedToday": 3,
      "closedToday": 2,
      "streakDays": 5,
      "closedDays": 12,
      "closedPct": 80,
      "avgPerDay": 1.2,
      "weeklyPlanned": 2,
      "weeklyClosed": 1,
      "weeklyClosedPct": 50,
      "weeklyStreak": 2
    }
  }
}
```

- Авторизация: только cookie-сессия; `req.user` обязателен.
- Сервисный ключ без сессии → `401 unauthorized`; параметр `userId` игнорируется, чужие данные недоступны.
- Данные собираются через существующий `stats.forUsers([user])`; пароль и хэш не отдаются.
- Новый `src/routes/me.js` → `createMeRouter({ stats })`.
- В `src/app.js`:
  - `createSessionAuth` создаётся один раз, если есть `auth`/`users`/`sessionService`;
  - при наличии `stats` монтируется `app.use('/api/me', sessionAuth.requireUser, createMeRouter({ stats }))`;
  - в SPA-fallback добавляется `'/users/:id'`.
- `src/server.js` уже передаёт `stats`; дополнительных зависимостей не нужно.
- `test/helpers/server.js` уже собирает `stats`; тестовый app получит роут автоматически.

### 3.2. Тесты backend (~5)

- `401` без сессии;
- `200` для обычного пользователя: поля user/stats, нет `passwordHash`;
- админ получает свою же статистику;
- сервисный ключ без сессии → `401`;
- query `?userId=<чужой>` не меняет результат.

---

## 4. Роутинг и навигация

### 4.1. Router

`public/lib/router.js`:

- `/users/:id` → `{ name: 'selfProfile', params: { id } }`;
- строгий шаблон `[0-9a-f]{24}`; иначе `notFound`.

`public/app.js`:

- после проверки авторизации в `renderRoute`:
  ```js
  if (route.name === 'selfProfile' && String(route.params.id) !== String(auth.user.id)) {
    await router.navigate(`/users/${auth.user.id}`, { replace: true });
    return;
  }
  ```
- неавторизованный `/users/:id` → `/login` (как остальные приватные маршруты);
- новый case `selfProfile` → показать секцию и загрузить данные.

### 4.2. Навигация

Сейчас:

```html
<a href="/admin" id="nav-admin">Админка</a>
<a href="/profile">Профиль</a>
```

Станет:

```html
<a href="/admin" id="nav-admin">Админка</a>
<a href="/users/…" id="nav-profile" data-nav>Профиль</a>
<a href="/profile" id="nav-settings" data-nav>Настройки</a>
```

- `renderNav()` выставляет `nav.profile.href = /users/${user.id}`;
- для админа видны все три ссылки; для обычного — «Профиль» и «Настройки»;
- заголовок страницы настроек (`#profile-heading`) меняется на «Настройки».

---

## 5. Frontend

### 5.1. Состояние

Новый срез в `public/lib/state.js`:

```js
profile: { user: null, stats: null, loading: false, error: null }
```

Действия: `profile/loadStarted`, `profile/loaded`, `profile/failed`, `profile/clear`.
Тесты редьюсера — по образцу `admin`.

### 5.2. API-клиент

`public/lib/api.js`:

```js
me: {
  async stats() {
    return (await request('/me/stats'))?.data ?? null;
  },
}
```

Юнит-тест: URL, метод, распаковка, ошибка.

### 5.3. Экран

Новая секция в `public/index.html`:

```html
<section id="self-view" hidden aria-labelledby="self-heading">
  <h2 id="self-heading" class="section-title">Профиль</h2>
  <p id="self-status" class="status" role="status" aria-live="polite"></p>
  <div id="self-content"></div>
</section>
```

Новый `public/lib/profile-view.js`:

- `renderSelfProfile(doc, { user, stats })`:
  - имя, роль/статус, часовой пояс, дата регистрации, последний вход;
  - сетка метрик: всего задач, сегодня, серия дней, неделя, % закрытых недель, серия недель, закрыто за 30 дней, доля, среднее;
  - действия: ссылка «Настройки» (`/profile`) и «Открыть календарь» (`/`);
  - **ни одной** административной кнопки (disable/enable) и **ни одного** календарного блока.
- Чтобы не расходиться с админской карточкой, вынести общий рендер метрик:
  - `public/lib/stats-view.js` — `stat(doc, label, value)` и `renderStatsGrid(doc, items)`;
  - `admin-view.js` использует его для своей сетки, `profile-view.js` — для своей.
  Это небольшой рефакторинг; календарь и кнопки админа остаются в `admin-view.js`.

`public/app.js`:

- `showSelfProfile()`: dispatch load, `client.me.stats()`, dispatch loaded/failed, рендер в `#self-content`, ошибка — в `#self-status`.
- `hideAllSections()` включает новую секцию.
- После логина/регистрации навигация обновляется автоматически (уже вызывает `renderNav`).

### 5.4. Настройки

- `public/index.html`: заголовок «Профиль» → «Настройки».
- Навигация: «Профиль» → новый маршрут, «Настройки» → `/profile`.
- URL `/profile` не меняется; старые ссылки работают.

---

## 6. Тесты UI (~10)

Новый/расширенный `test/integration/ui.test.js`:

- навигация: «Профиль» ведёт на `/users/<свой-id>`, «Настройки» — на `/profile`;
- `/users/<свой-id>` показывает имя, TZ, метрики, кнопки «Настройки»/«Календарь»;
- нет календаря, нет disable/enable, нет чужих данных;
- `/users/<чужой-id>` редиректит на свой URL (проверяется `window.location.pathname`), статистика чужого не запрашивается;
- неавторизованный `/users/:id` → `/login`;
- админ видит «Админка», «Профиль», «Настройки»; его self-страница работает;
- страница настроек: заголовок «Настройки», форма пароля и TZ на месте;
- ошибка `/api/me/stats` → сообщение в `#self-status`, без падения;
- mock API: `me.stats` в `test/helpers/fake-api.js`, счётчик вызовов.

Плюс:
- `test/unit/router.test.js` — `/users/:id`, query, трейлинг-слэш, невалидный id;
- `test/unit/state.test.js` — срез `profile`;
- `test/unit/api.test.js` — `me.stats`;
- `test/static.test.js` — SPA-fallback для `/users/<id>`.

---

## 7. Документация

- README:
  - Web UI: `/users/:id` — личный профиль; `/profile` — настройки;
  - API: `GET /api/me/stats`;
  - тесты/структура: новый `profile-view.js`, `me`-роут;
  - roadmap: личный профиль со статистикой отметить выполненным; расширенный дашборд (календарь/графики) оставить в планах.
- `docs/plan-self-profile.md` — статус после реализации.
- При необходимости — короткая запись в `docs/test-audit.md` об новых тестах.

---

## 8. Порядок и TDD-фазы

| Фаза | Содержание | Оценка |
| --- | --- | --- |
| 1 | `GET /api/me/stats` + интеграционные тесты | 1 ч |
| 2 | Router `/users/:id`, guard, SPA-fallback + unit-тесты | 1 ч |
| 3 | Навигация, секция, `profile`-срез, API-клиент | 1 ч |
| 4 | `profile-view.js`, общий `stats-view.js`, экран | 1.5 ч |
| 5 | Переименование настроек, UI-тесты | 1 ч |
| 6 | README, пересборка, скриншоты | 0.5 ч |

Итого ~6 часов. Каждая фаза — красный тест → зелёный → рефакторинг.

---

## 9. Приёмка

1. `/users/<свой-id>` открывается, показывает профиль и статистику; календаря и админских действий нет.
2. `/users/<чужой-id>` перенаправляет на свой профиль; данные чужого не отдаются.
3. Анонимный запрос `/users/:id` уводит на логин.
4. Навигация: «Профиль» → `/users/:id`, «Настройки» → `/profile`; у админа есть «Админка».
5. Заголовок и кнопка настроек — «Настройки»; URL `/profile` прежний.
6. `GET /api/me/stats` не принимает чужой id, не отдаёт хэш, работает для админа и обычного пользователя.
7. `npm test` и `npm run test:coverage` зелёные; README актуален.

---

## 10. Риски

| Риск | Смягчение |
| --- | --- |
| Дублирование разметки метрик между админкой и профилем | Общий `stats-view.js` |
| Редирект-петля `/users/:id` | Редирект только при `id !== auth.user.id`, с `replace` |
| Гонка при загрузке auth и профиля | `showSelfProfile` вызывается после `ensureBooted()` в `renderRoute` |
| Утечка статистики другого пользователя | API не принимает id, берёт только `req.user` |
| Регрессия админской карточки | Её тесты остаются, меняется только рендер метрик |
| Долгая загрузка статистики (материализация недель) | Один пользователь, 8 недель; уже так работает админка |


---

## Статус: выполнено

- `GET /api/me/stats` — только сессия, без чужих данных.
- `/users/:id` — личный профиль и статистика, без календаря; чужой id редиректит на свой.
- Навигация: «Профиль» → `/users/:id`, «Настройки» → `/profile`; заголовок настроек обновлён.
- Общий `stats-view.js` для админской карточки и личного профиля.
- **314 тестов**, покрытие 99.55 / 88.64 / 97.15 (актуально на 2026-11-26).
