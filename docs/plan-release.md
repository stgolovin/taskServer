# План: GitHub, CI, подготовка к деплою, деплой

Статус: **пункты добавлены, реализация не начата**.
Порядок: 1 → 2 → 3 → 4. Каждый этап — отдельный коммит/PR.

---

## 1. Репозиторий на GitHub

- [ ] `git init`, проверить `.gitignore` (`.env`, `.npm-cache`, `.tmp`, `node_modules`, `coverage`).
- [ ] Убедиться, что в индекс не попадают секреты и локальные артефакты.
- [ ] Первый коммит `main` (текущее состояние: 312 тестов, mobile e2e, lint/format зелёные).
- [ ] Создать репозиторий на GitHub (нужны: имя, владелец, private/public).
- [ ] `git remote add origin …`, `git push -u origin main`.
- [ ] Включить защиту `main`: PR + обязательный зелёный CI (после этапа 2).

**Нужно от тебя:** имя репозитория, аккаунт/организация, private или public.

---

## 2. CI на GitHub Actions

Детальный план: [plan-ci.md](plan-ci.md).
Зафиксировано: mobile e2e обязателен, Docker только build, Node 22 + 24.

- [ ] `.github/workflows/ci.yml`:
  - [ ] checkout, setup-node (22 и 24), `npm ci`;
  - [ ] `npm run lint`, `npm run format:check`;
  - [ ] сервис-контейнер `mongo:7` с healthcheck;
  - [ ] `REQUIRE_DB=1 npm run test:coverage`;
  - [ ] кэш npm;
  - [ ] артефакт/вывод покрытия.
- [ ] Отдельный job (опционально): `docker build` без push.
- [ ] Job `mobile`: `npx playwright install --with-deps chromium webkit` + `npm run test:mobile` (обязательный, без Mongo).
- [ ] Job `docker`: `docker build` без push.
- [ ] Включить branch protection: PR не мержится без CI.

**Приёмка:** красный тест/линт краснит PR; без Mongo CI падает, а не скипает; прогон ≤ 3–5 минут.

---

## 3. Подготовка проекта к деплою

### Конфигурация

- [ ] Production compose/override:
  - [ ] убрать проброс `27017` наружу;
  - [ ] `restart: unless-stopped`, healthcheck;
  - [ ] `env_file`/секреты, без `dev-key-change-me`;
  - [ ] `COOKIE_SECURE=true`, HTTPS-only за reverse proxy.
- [ ] Reverse proxy (рекомендую Caddy) + автоматический TLS.
- [ ] `REGISTRATION_OPEN=false` после создания первого админа.
- [ ] Firewall: открыты только 80/443 и SSH; Mongo только внутри Docker-сети.
- [ ] Скрипт бэкапа Mongo (`mongodump`) и проверка восстановления.
- [ ] Ротация/сбор логов, внешний healthcheck-мониторинг.
- [ ] Документация: production `.env.example`, runbook, rollback.

### Сервер

- [ ] VPS/сервер с Docker и Docker Compose.
- [ ] Домен и DNS-запись на IP.
- [ ] SSH-ключи, отдельный deploy-пользователь, обновления безопасности.
- [ ] Достаточно диска под Mongo-данные и бэкапы.

**Приёмка:** `docker compose -f docker-compose.prod.yml up -d` поднимает приложение, TLS работает, наружу не торчит Mongo, бэкап создаётся и восстанавливается.

---

## 4. Деплой

- [ ] Создать production `.env` с секретами.
- [ ] Поднять Mongo, приложение и reverse proxy.
- [ ] Проверить `/health`, HTTPS, cookie (`Secure`, `HttpOnly`).
- [ ] Зарегистрировать первого админа, затем `REGISTRATION_OPEN=false` и перезапуск.
- [ ] Smoke-тест: вход, день, создание/закрытие задачи, админка, `/users/:id`.
- [ ] Настроить бэкап по cron и первый прогон.
- [ ] Зафиксировать rollback-процедуру (предыдущий образ/тег + бэкап).

**Нужно от тебя:** сервер (провайдер/IP), домен, способ TLS (Caddy/Nginx/готовый), нужен ли автоматический деплой из GitHub Actions или ручной по SSH.

---

## Порядок и зависимости

| Этап | Зависит от | Оценка |
| --- | --- | ---: |
| 1. GitHub repo | — | 30 мин |
| 2. CI | 1 | 1–2 ч |
| 3. Подготовка к деплою | 1 | 2–4 ч |
| 4. Деплой | 2, 3 + сервер/домен | 1–2 ч |

CI (этап 2) закрывает ранее отложенный пункт **C1**.
