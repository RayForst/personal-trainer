# Деплой личного терминала на DigitalOcean

Автоматизация проверенного флоу из [DEPLOY.md](../DEPLOY.md): bare-metal, PM2 + MongoDB + nginx + certbot.

## 0. Купить droplet

- **Ubuntu 24.04 LTS**
- **Минимум 2GB RAM** (Basic Regular, ~$12/мес). На 1GB тоже заведётся — скрипт сам создаст swap, но сборка будет медленной.
- Регион поближе (Frankfurt/Amsterdam), SSH-ключ добавить при создании.

## 1. Залить код

**Вариант А — без git-remote (rsync с ноутбука):**
```bash
./deploy/sync-local.sh root@<IP>          # код + локальные медиа-файлы
```

**Вариант Б — через GitHub:** просто передай `REPO_URL` на шаге 2.

## 2. Один раз: настроить сервер

```bash
ssh root@<IP>

# минимально (спросит логин/пароль терминала):
bash /opt/personal-trainer/deploy/setup-vps.sh

# или сразу с доменом и TLS (DNS уже должен указывать на IP!):
DOMAIN=trainer.scape-dev.com EMAIL=you@mail.com \
  bash /opt/personal-trainer/deploy/setup-vps.sh
```

Скрипт идемпотентен — можно перезапускать.

## 3. Данные: перенос и синхронизация

```bash
pnpm data:push   # ЛОКАЛЬНАЯ база + медиа → на сервер (перезапишет серверную!)
pnpm data:pull   # СЕРВЕРНАЯ база + медиа → локально (перезапишет локальную!)
```

Обе команды **перед перезаписью автоматически бэкапят целевую сторону** в `backups/`
(локально или в `/opt/personal-trainer/backups` на сервере) и спрашивают подтверждение
перед импортом.

**Правило одного источника правды:** вносишь данные с телефона → перед локальными
правками сначала `data:pull`, после правок — `data:push`. Иначе затрёшь свежие записи.

<details><summary>Вручную, по шагам</summary>

```bash
pnpm db:export                                        # → backups/personal-trainer_*.tar.gz
scp backups/personal-trainer_*.tar.gz root@<IP>:/tmp/
ssh root@<IP>
cd /opt/personal-trainer
./scripts/import-db.sh /tmp/personal-trainer_*.tar.gz
pm2 restart personal-trainer
rsync -avz media/ root@<IP>:/opt/personal-trainer/media/   # медиа, локально
```
</details>

## 4. Обновления потом — одна команда

```bash
pnpm deploy:vps          # локальная сборка → код и сборка на сервер → рестарт
pnpm deploy:vps:media    # то же + залить локальные медиа-файлы
pnpm deploy:vps:remote   # запасной путь: сборка на сервере (сайт лежит ~10 минут)
```

Хост зашит в [push.sh](push.sh) (`root@134.122.87.194`), переопределяется так:
`DEPLOY_TARGET=root@1.2.3.4 pnpm deploy:vps`

**Как это устроено.** Проект собирается на ноутбуке в `.next-deploy/` (отдельно от `.next`
dev-сервера — его можно не останавливать), готовая сборка заливается на сервер в
`.next-incoming/`, рядом с работающей. Дальше [activate.sh](activate.sh) ставит зависимости,
гонит миграции, подменяет `.next` и перезапускает PM2. Сайт недоступен только на время
рестарта — секунды; скрипт в конце печатает измеренный простой.

- Локальная сборка упала → до сервера дело не доходит, сайт работает как работал.
- Новая сборка не ответила на `/login` за 60 с → скрипт сам возвращает предыдущую
  (`.next-prev/`), а неудачную оставляет в `.next-failed/`. Откатывается только сборка:
  код и `node_modules` на сервере остаются новыми.
- Ручной откат на предыдущую сборку (на сервере, под `appuser`):
  `cd /opt/personal-trainer && mv .next .next-failed && mv .next-prev .next && pm2 restart personal-trainer`

<details><summary>Вручную, по шагам</summary>

```bash
NEXT_DIST_DIR=.next-deploy pnpm build              # локально
./deploy/sync-local.sh root@<IP> --no-media        # код
rsync -az --delete --exclude /cache --exclude /standalone \
  .next-deploy/ root@<IP>:/opt/personal-trainer/.next-incoming/
ssh root@<IP> 'bash /opt/personal-trainer/deploy/activate.sh'
```

Сборка на сервере, как раньше (нужна и при деплое через git):

```bash
./deploy/sync-local.sh root@<IP> --no-media   # локально (или git push)
ssh root@<IP> 'bash /opt/personal-trainer/deploy/update.sh'
```
</details>

## Важное

- **Без домена = без HTTPS**: логин/пароль ходят открытым текстом. Заведи поддомен и перезапусти setup с `DOMAIN=` и `EMAIL=`.
- MongoDB слушает только `127.0.0.1` — наружу не торчит.
- Бэкап на сервере: `cd /opt/personal-trainer && ./scripts/export-db.sh` (+ забрать архив scp; медиа — отдельно `rsync media/`).
- Логи: `pm2 logs personal-trainer`, статус: `pm2 status`, монга: `systemctl status mongod`.
