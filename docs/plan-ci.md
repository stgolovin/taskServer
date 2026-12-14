# План: CI на GitHub Actions

Статус: **реализовано, CI зелёный (2026-11-26)**. Остался ручной шаг — branch protection.
Родительский план: [plan-release.md](plan-release.md), этап 2.
Репозиторий: `git@github.com:stgolovin/taskServer.git`, ветка по умолчанию `main`.

---

## 1. Зафиксированные решения

| Вопрос | Решение |
| --- | --- |
| Mobile e2e | **В CI, обязательный job**: Chromium + WebKit, `npm run test:mobile`, без Mongo |
| Docker | **Build + validate compose config**, без registry и push |
| Node | Матрица **22.x и 24.x** |
| MongoDB | Service-контейнер `mongo:7`, healthcheck |
| Coverage | `REQUIRE_DB=1 npm run test:coverage`, пороги 95/85/90 |
| Lint/format | Отдельный быстрый job |
| Branch protection | После первого зелёного прогона: PR + обязательные checks |
| Deploy | CI не деплоит; деплой ручной по SSH ([runbook.md](runbook.md)) |

---

## 2. Состав workflow

Файл: `.github/workflows/ci.yml`.
Триггеры: `push` в `main`, `pull_request` в `main`.
Concurrency: отменять предыдущий прогон той же ветки.
Permissions: `contents: read` (плюс стандартные для Actions).

```
quality (Node 24)
  npm ci
  npm run lint
  npm run format:check

test (Node 22, 24)
  mongodb:7 service + healthcheck
  npm ci
  REQUIRE_DB=1 npm run test:coverage
  coverage.txt -> artifact

mobile (Node 24)
  npm ci
  npx playwright install --with-deps chromium webkit
  npm run test:mobile
  test-results/ -> artifact при падении

docker (Node 24 / ubuntu)
  docker build -t task-server:ci .
```

### Порядок и зависимости

- `quality`, `test`, `mobile`, `docker` идут параллельно.
- Merge разрешён только когда все четыре зелёные.
- `mobile` не зависит от Mongo: Playwright перехватывает API через `page.route`, `test/e2e/server.js` без Mongo.
- `docker` использует уже существующий `Dockerfile` и не требует секретов.

---

## 3. Детали jobs

### 3.1. quality

```yaml
runs-on: ubuntu-latest
steps:
  - checkout
  - setup-node 24, cache npm
  - npm ci
  - npm run lint
  - npm run format:check
```

Быстрый job, чтобы ошибки стиля падали раньше тяжёлых тестов.

### 3.2. test (matrix)

```yaml
strategy:
  fail-fast: false
  matrix:
    node: [22.x, 24.x]
services:
  mongo:
    image: mongo:7
    ports: ['27017:27017']
    options: >-
      --health-cmd "mongosh --quiet --eval 'db.adminCommand(\"ping\").ok'"
      --health-interval 10s
      --health-timeout 5s
      --health-retries 5
env:
  MONGODB_URI: mongodb://127.0.0.1:27017
  API_KEY: ci-test-key
  REQUIRE_DB: '1'
  LOG_LEVEL: error
steps:
  - checkout
  - setup-node matrix.node, cache npm
  - npm ci
  - npm run test:coverage 2>&1 | tee coverage.txt
  - actions/upload-artifact@v4 (coverage.txt, if: always())
```

- `REQUIRE_DB=1` гарантирует, что при недоступной Mongo CI упадёт, а не скипнет интеграционные тесты.
- Каждый тестовый файл использует свою `*_test` БД; конфликтов нет.
- Node 22.x — актуальный минор (поддерживает coverage thresholds), 24.x соответствует Docker.

### 3.3. mobile

```yaml
runs-on: ubuntu-latest
steps:
  - checkout
  - setup-node 24, cache npm
  - npm ci
  - cache Playwright browsers (key по package-lock)
  - npx playwright install --with-deps chromium webkit
  - npm run test:mobile
  - upload test-results (if: failure())
```

- Браузеры кэшируются, но первый прогон будет дольше.
- Job обязательный: мобильная геометрия — часть Definition of Done.
- Если WebKit окажется нестабильным в CI — отдельным решением можно оставить только Chromium, но не убирать job молча.

### 3.4. docker

```yaml
runs-on: ubuntu-latest
steps:
  - checkout
  - docker build -t task-server:ci .
```

- Проверяет Dockerfile/сборку, не публикует образ.
- Позже, при деплое, можно добавить GHCR push и теги.

---

## 4. Кэш и время

- `actions/setup-node` cache: `npm`.
- Playwright browsers: `actions/cache` по хэшу `package-lock.json`/версии Playwright.
- Ожидаемое время:
  - quality ~30–60 с;
  - test (2 версии) ~2–4 мин;
  - mobile ~2–3 мин;
  - docker ~1–2 мин.
- Private repo расходует Actions minutes; параллельные jobs ускоряют feedback, но суммарно те же минуты.

---

## 5. Защита main

После первого зелёного прогона в настройках GitHub:

- [ ] Require a pull request before merging.
- [ ] Require status checks: `quality`, `test (22.x)`, `test (24.x)`, `mobile`, `docker`.
- [ ] Require branches to be up to date before merging.
- [ ] Запретить direct push в `main` (по возможности).
- [ ] Не включать auto-merge до стабилизации.

Проверить, что branch protection не ломает solo-разработку: при необходимости разрешить admin bypass, но не отключать checks.

---

## 6. Порядок реализации

1. Создать `.github/workflows/ci.yml` (без branch protection).
2. Закоммитить в отдельную ветку `ci/github-actions`, открыть PR в `main`.
3. Прогнать все jobs, починить инфраструктурные мелочи (healthcheck Mongo, Playwright cache).
4. Смержить PR.
5. Включить branch protection с обязательными checks.
6. Обновить `plan-release.md` (этап 2 → выполнено) и README.

**Оценка:** 1–2 часа + 1–2 итерации на стабилизацию первого прогона.

---

## 7. Приёмка

- [ ] PR с падающим lint/format/тестом краснеет.
- [ ] CI падает при недоступной Mongo, а не скипает.
- [ ] Тесты проходят на Node 22 и 24.
- [ ] Mobile e2e проходит в Chromium и WebKit.
- [ ] Docker-образ собирается.
- [ ] `coverage.txt` доступен как artifact.
- [ ] Branch protection требует все checks.
- [ ] Время полного прогона ≤ 5–6 минут (без первого прогрева кэша).

---

## 8. Риски

| Риск | Смягчение |
| --- | --- |
| Mongo service не готов к тестам | healthcheck + `REQUIRE_DB=1`; при необходимости retry |
| Playwright WebKit нестабилен на ubuntu | кэш браузеров, отдельный job; при системных флейках — Chromium-only отдельным решением |
| Node 22 не поддерживает coverage thresholds | использовать актуальный `22.x`; проверить в первом прогоне |
| Долгий первый прогон | кэш npm/Playwright; не считать первый прогон эталоном времени |
| Private repo minutes | параллельные jobs, concurrency cancel, не гонять Docker на каждом PR при необходимости |
| Branch protection блокирует solo-разработку | разрешить PR и self-merge; admin bypass только при необходимости |


---

## 9. Фактический статус (2026-11-26)

- Workflow: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), коммит `ecdede8`.
- Jobs: `quality`, `test (22.x)`, `test (24.x)`, `mobile`, `docker` — зелёные на `main`.
- Mobile e2e: обязательный job; первый прогон поймал ширину tap-target 41.95 px у `.user-card-name`; исправлено `min-width: var(--tap)` в `public/styles.css` (коммит `8256ba3`).
- Локально: 334 node-тестов; mobile — 94 passed / 41 skipped.
- Мобильные браузеры в CI: Chromium + WebKit; артефакты `test-results` при падении, coverage — artifact.
- **Не сделано:** branch protection с обязательными checks — ручной шаг в настройках GitHub.
- **2026-12-14:** в job `quality` добавлен шаг `npm run typecheck` (`tsc --noEmit`) после перехода бэкенда на TypeScript — [plan-typescript.md](plan-typescript.md).
