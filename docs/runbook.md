# Runbook: habitude.ru

Оперативный справочник по продовому серверу. Деплой и план — [plan-release.md](plan-release.md).

## Где что лежит

| Что | Где |
| --- | --- |
| Сервер | Hetzner CPX12, Helsinki, `204.168.241.89`, Ubuntu 26.04 |
| SSH | `ssh tatooine` (алиас в `~/.ssh/config`); рабочие команды — от пользователя `deploy` (см. ниже) |
| Код | `/home/deploy/taskserver` (git, ветка `main`) |
| Секреты | `/home/deploy/taskserver/.env.production` (не в git, права 600) |
| Домен | `habitude.ru` + `www`, DNS у reg.ru (`ns1/ns2.reg.ru`) |
| TLS | Caddy, автопродление, состояние в volume `taskserver_caddy-data` |
| Worker | сервис `worker` в prod-compose: тот же образ, `node scripts/reminders.ts`, без портов |
| VAPID | ключи только в `.env.production`; смена ключей обнуляет все push-подписки |

Состояние: прод обновлён 2026-12-14 (коммит `b01c90a`, совпадает с `main`); `app` и `mongo` — healthy, `caddy` и `worker` — up; PWA/Web Push включены (VAPID-ключи в `.env.production`), первый админ создан. **Регистрация новых пользователей открыта с 2026-12-14** (`REGISTRATION_OPEN=true`) — [plan-release](plan-release.md).

## Базовые команды

Все команды выполняются от пользователя `deploy` из `~/taskserver`. Алиас `tatooine` сейчас подключается как `root`, поэтому используйте `ssh -l deploy tatooine` или после входа — `sudo -iu deploy`. Полная форма compose длинная, поэтому удобно один раз определить алиас:

```bash
alias dc='docker compose --env-file .env.production -f docker-compose.yml -f docker-compose.prod.yml'
```

Дальше:

```bash
dc ps                 # статус контейнеров и health
dc logs -f --tail 100 app
dc logs caddy --tail 50
dc restart caddy
dc up -d --build      # пересобрать и поднять после git pull
dc down               # остановить (данные в volume остаются)
```

Проверка снаружи:

```bash
curl -s https://habitude.ru/health     # {"status":"ok","db":"up"}
```

## Деплой обновления

```bash
ssh tatooine
cd ~/taskserver
git pull
dc up -d --build
dc ps
curl -s https://habitude.ru/health
```

Если менялись только файлы конфигурации (без кода), хватит `dc up -d`.

## Откат

```bash
git log --oneline -5          # найти предыдущий коммит
git reset --hard <sha>
dc up -d --build
```

Данные в volumes (`mongo-data`, `caddy-data`) откат не затрагивает. Если сломалась схема данных — откат кода не поможет, нужен бэкап Mongo.

## Уведомления (Web Push)

Ключи `VAPID_*` лежат только в `.env.production`. Сгенерировать один раз:

```bash
npx web-push generate-vapid-keys
```

Менять ключи нельзя без потери всех подписок; хранить в секретах вместе с `API_KEY`.

```bash
dc ps                                           # app, mongo, caddy, worker
dc logs worker --tail 50                        # "reminder worker started", "reminder pass complete"
curl -s https://habitude.ru/api/push/config     # {"data":{"enabled":true,"publicKey":"…"}}
dc run --rm worker node scripts/reminders.ts --once   # один проход вручную
```

Ручная проверка на iPhone: открыть `https://habitude.ru` в Safari → «Поделиться» → «На экран „Домой“» → запустить с домашнего экрана → Настройки → Уведомления → «Подключить это устройство», включить сводку и выбрать время. Доставка при закрытом PWA зависит от iOS и не гарантируется, но проверена 2026-12-12 на реальном iPhone: уведомления приходят регулярно, в том числе на Apple Watch.

Если worker не отправляет: `dc logs worker --tail 100`; чаще всего не заданы VAPID-ключи (в логах `Push disabled`) или недоступна Mongo.

## Диагностика

**Сайт не открывается, `502 Bad Gateway`.** Приложение не отвечает:

```bash
dc ps                  # есть ли app, healthy ли
dc logs app --tail 50  # ошибка старта, обычно Mongo или env
dc exec app node -e "fetch('http://127.0.0.1:3000/health').then(r=>r.text()).then(console.log)"
```

**Сертификат не выпускается.** Смотреть логи Caddy:

```bash
dc logs caddy --tail 80 | grep -i -E 'error|obtain|acme'
dig +short habitude.ru            # должен вернуть 204.168.241.89
curl -I http://habitude.ru/       # должен быть 308 на https
```

Типичные причины: DNS не указывает на сервер, 80/443 заняты, закончился лимит Let's Encrypt. После исправления — `dc restart caddy`, иначе он ждёт в backoff до 20 минут.

**Кончилось место.**

```bash
df -h /
docker system df
docker image prune -f
```

Логи ограничены 10 МБ × 3 файла на контейнер, но образы и кэш сборки растут. Полный диск сначала ломает Mongo.

**Кончилась память / сервер тормозит.**

```bash
free -m
docker stats --no-stream
```

Swap 2 ГБ уже включён. Если приложение стабильно ест больше — смотреть утечку, а не увеличивать swap.

**Mongo не отвечает.**

```bash
dc exec mongo mongosh --quiet --eval 'db.adminCommand("ping")'
dc logs mongo --tail 50
```

## Безопасность

- Вход по SSH только по ключу (`PasswordAuthentication no`, для root — `prohibit-password`).
- Наружу слушаются только 22, 80 и 443; Mongo и app не опубликованы (только Docker-сеть). `ufw` при этом выключен — ограничение держится на публикациях портов в Compose, включить firewall по [plan-release.md](plan-release.md).
- Регистрация новых пользователей открыта с 2026-12-14 (`REGISTRATION_OPEN=true`); закрывается обратной правкой флага и recreate `app`. После набора аккаунтов флаг стоит вернуть в `false`.
- Секреты лежат только в `.env.production` на сервере и в переменных CI. VAPID private key не логируется и не отдаётся клиенту.

## Чего пока нет

- Бэкапа Mongo (`mongodump`) — единственная копия данных живёт на сервере.
- Внешнего мониторинга: если сайт упадёт, узнаете об этом только при заходе.
- Firewall: `ufw` выключен (открытость ограничена только Docker-публикациями).
