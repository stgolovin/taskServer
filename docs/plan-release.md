# План: GitHub, CI, подготовка к деплою, деплой

Статус: **этапы 1–4 в основном выполнены: репозиторий и CI готовы, production развёрнут на [habitude.ru](https://habitude.ru) (2026-12-03), включая PWA/Web Push. Не закрыты: branch protection, firewall (`ufw` выключен), бэкап Mongo, внешний мониторинг**.
Порядок: 1 → 2 → 3 → 4.

---

## 1. Репозиторий на GitHub

- [x] `git init`, проверить `.gitignore` (`.env`, `.npm-cache`, `.tmp`, `node_modules`, `coverage`).
- [x] Убедиться, что в индекс не попадают секреты и локальные артефакты.
- [x] Первый коммит `main` (314 node-тестов, mobile e2e, lint/format зелёные).
- [x] Создать private-репозиторий [stgolovin/taskServer](https://github.com/stgolovin/taskServer).
- [x] `git remote add origin …`, `git push -u origin main`.
- [ ] Включить защиту `main`: PR + обязательный зелёный CI (после этапа 2).

---

## 2. CI на GitHub Actions

Детальный план: [plan-ci.md](plan-ci.md).
Зафиксировано: mobile e2e обязателен, Docker только build, Node 22 + 24.

- [x] `.github/workflows/ci.yml`:
  - [x] checkout, setup-node (22 и 24), `npm ci`;
  - [x] `npm run lint`, `npm run format:check`;
  - [x] сервис-контейнер `mongo:7` с healthcheck;
  - [x] `REQUIRE_DB=1 npm run test:coverage`;
  - [x] кэш npm;
  - [x] артефакт/вывод покрытия.
- [x] Отдельный job (опционально): `docker build` без push.
- [x] Job `mobile`: `npx playwright install --with-deps chromium webkit` + `npm run test:mobile` (обязательный, без Mongo).
- [x] Job `docker`: `docker build` без push.
- [ ] Включить branch protection: PR не мержится без CI.

**Факт:** CI зелёный на `main` (качество, тесты Node 22/24, mobile, docker). Первый прогон выявил tap-target 41.95 px; исправлено `8256ba3` (`min-width: 44px`).

**Осталось:** branch protection с обязательными checks.

**Приёмка:** красный тест/линт краснит PR; без Mongo CI падает, а не скипает; прогон ≤ 3–5 минут.

---

## 3. Подготовка проекта к деплою

> **2026-11-27:** добавлен каркас Docker-профилей: base без публичных портов, dev/prod override, `.env.production.example`, npm-скрипты. Caddy/TLS, бэкапы, мониторинг и сервер ещё не сделаны.

> **2026-12-03:** добавлен Caddy с автоматическим TLS: `Caddyfile`, сервис `caddy` в prod-override, обязательный `SITE_ADDRESS` в `.env.production.example`. Сервер `tatooine` (Hetzner CPX12, Helsinki, Ubuntu 26.04): Docker 29.10 + compose, deploy-пользователь с sudo, вход по паролю в sshd отключён. Домена пока нет — проверка идёт на `<ip>.nip.io`.

> **2026-12-03 (деплой):** домен `habitude.ru` + `www` подключён, прод развёрнут на коммите `0687f01`. Проверено снаружи и по SSH: `https://habitude.ru/health` → `{"status":"ok","db":"up"}`, HTTP → 308 на HTTPS, HSTS, `www` отвечает; `app` и `mongo` — healthy, `caddy` — up; наружу слушаются только 22/80/443, Mongo и app не опубликованы; `.env.production` — `600 deploy:deploy`, `REGISTRATION_OPEN=false`, `COOKIE_SECURE=true`; первый админ создан, регистрация закрыта. Не сделано: `ufw` выключен, бэкапа Mongo и внешнего мониторинга нет.

### Конфигурация

- [x] Production compose/override:
  - [x] убрать проброс `27017` наружу;
  - [x] `restart: unless-stopped`, healthcheck;
  - [x] `env_file`/секреты, без `dev-key-change-me`;
  - [x] `COOKIE_SECURE=true`, HTTPS-only за reverse proxy.
- [x] Reverse proxy (Caddy) + автоматический TLS.
- [x] `REGISTRATION_OPEN=false` после создания первого админа.
- [ ] Firewall: открыты только 80/443 и SSH; Mongo только внутри Docker-сети.
- [ ] Скрипт бэкапа Mongo (`mongodump`) и проверка восстановления.
- [x] Ротация логов Docker (`max-size: 10m`, `max-file: 3` на сервис).
- [ ] Внешний healthcheck-мониторинг (Better Stack / UptimeRobot на `/health`).
- [x] Документация: production `.env.example`, runbook ([runbook.md](runbook.md)), rollback.

### Сервер

- [x] VPS/сервер с Docker и Docker Compose.
- [x] Домен и DNS-запись на IP (`habitude.ru` + `www`, 2026-12-03).
- [x] SSH-ключи, отдельный deploy-пользователь, обновления безопасности.
- [x] Достаточно диска под Mongo-данные и бэкапы.

**Приёмка:** `docker compose -f docker-compose.prod.yml up -d` поднимает приложение, TLS работает, наружу не торчит Mongo, бэкап создаётся и восстанавливается.

---

## 4. Деплой

- [x] Создать production `.env` с секретами.
- [x] Поднять Mongo, приложение и reverse proxy.
- [x] Проверить `/health`, HTTPS, cookie (`Secure`, `HttpOnly`).
- [x] Зарегистрировать первого админа, затем `REGISTRATION_OPEN=false` и перезапуск.
- [x] Smoke-тест: вход, день, создание/закрытие задачи, админка, `/users/:id`.
- [ ] Настроить бэкап по cron и первый прогон.
- [x] Зафиксировать rollback-процедуру (предыдущий образ/тег + бэкап).

**Факт:** прод развёрнут 2026-12-03; `app` и `mongo` healthy, `caddy` up; в базе есть серия, дневные экземпляры и сессии, админ создан. Единственный незакрытый пункт деплоя — бэкап; rollback описан в [runbook.md](runbook.md).

**2026-12-03 (PWA/Web Push):** поверх деплоя выкачены PWA-оболочка, подписки и worker ежедневных напоминаний (коммит `51333cb`); VAPID-ключи добавлены в `.env.production`; `/api/push/config` отдаёт `enabled: true`, worker в статусе up. Доставка проверена на реальном iPhone 2026-12-12, уведомления также приходят на Apple Watch.

**Решено:** сервер `tatooine`, домен `habitude.ru` + `www`, TLS через Caddy, деплой ручной по SSH ([runbook.md](runbook.md)); автоматического деплоя из CI нет. Осталось эксплуатационное: включить ufw, настроить бэкап Mongo, внешний мониторинг и branch protection.

**2026-12-14 (регистрация):** по решению пользователя регистрация новых пользователей снова открыта: `.env.production` → `REGISTRATION_OPEN=true`, `app` пересоздан; проверено снаружи — `POST /api/auth/register` с пустым телом отвечает `400 validation_error` (флаг открыт), `/health` → ok. В этой же выкладке на прод ушли коммиты `0ca6999` (спиннер pull-to-refresh) и `b01c90a` (подтверждение пароля при регистрации).

---

## Порядок и зависимости

| Этап | Зависит от | Оценка |
| --- | --- | ---: |
| 1. GitHub repo | — | 30 мин |
| 2. CI | 1 | 1–2 ч |
| 3. Подготовка к деплою | 1 | 2–4 ч |
| 4. Деплой | 2, 3 + сервер/домен | 1–2 ч |

CI (этап 2) закрывает ранее отложенный пункт **C1**.
