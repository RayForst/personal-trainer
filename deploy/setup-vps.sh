#!/usr/bin/env bash
#
# ============================================================
#  ЛИЧНЫЙ ТЕРМИНАЛ — первичная настройка чистого VPS
# ============================================================
#  Целевая ОС: Ubuntu 24.04 LTS (DigitalOcean droplet, от 2GB RAM)
#  Запуск: под root на СВЕЖЕМ сервере.
#
#  Что делает:
#   1. Обновляет систему, ставит базовые пакеты
#   2. Создаёт swap 3G (если RAM < 4GB) — иначе next build упадёт по памяти
#   3. Настраивает firewall (ufw): SSH + HTTP/HTTPS
#   4. Ставит Node.js 22, pnpm, PM2
#   5. Ставит MongoDB 7.0 (слушает только 127.0.0.1)
#   6. Ставит nginx + certbot
#   7. Клонирует репозиторий (или использует уже загруженный код)
#   8. Генерирует .env (PAYLOAD_SECRET — случайный)
#   9. Собирает проект, прогоняет миграции Payload
#  10. Запускает через PM2 + автозапуск при ребуте
#  11. Настраивает nginx reverse proxy (+ TLS, если задан домен)
#
#  Использование:
#    # минимально (код зальёшь потом через deploy/sync-local.sh):
#    bash setup-vps.sh
#
#    # всё сразу:
#    DOMAIN=trainer.example.com \
#    EMAIL=you@example.com \
#    REPO_URL=git@github.com:you/personal-trainer.git \
#    AUTH_USERNAME=SERGIO \
#    AUTH_PASSWORD='секрет' \
#    bash setup-vps.sh
#
#  Переменные (все опциональны):
#    DOMAIN        — домен для nginx + TLS. Без него — раздача по IP на 80 порту БЕЗ шифрования
#    EMAIL         — почта для Let's Encrypt (обязательна вместе с DOMAIN для TLS)
#    REPO_URL      — git-репозиторий проекта. Если не задан — жду код в $APP_DIR
#    APP_DIR       — куда ставить (по умолчанию /opt/personal-trainer)
#    AUTH_USERNAME / AUTH_PASSWORD — логин в терминал (иначе спрошу интерактивно)
#    DB_NAME       — имя базы MongoDB (по умолчанию personal-trainer)
#    NODE_MAJOR    — мажорная версия Node (по умолчанию 22)
#
#  Скрипт идемпотентен: повторный запуск ничего не ломает.
# ============================================================

set -euo pipefail

# ---------- параметры ----------
DOMAIN="${DOMAIN:-}"
EMAIL="${EMAIL:-}"
REPO_URL="${REPO_URL:-}"
APP_DIR="${APP_DIR:-/opt/personal-trainer}"
DB_NAME="${DB_NAME:-personal-trainer}"
NODE_MAJOR="${NODE_MAJOR:-22}"
PNPM_VERSION="${PNPM_VERSION:-10}"
MONGO_VERSION="${MONGO_VERSION:-7.0}"

# ---------- оформление ----------
GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'
log()  { echo -e "${GREEN}[SETUP]${NC} $*"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $*"; }
die()  { echo -e "${RED}[FAIL]${NC} $*"; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Запускай под root: sudo bash setup-vps.sh"
grep -qi ubuntu /etc/os-release || warn "Скрипт писался под Ubuntu 24.04 — на другой ОС возможны сюрпризы"

export DEBIAN_FRONTEND=noninteractive

# ============================================================
log "1/11 Обновление системы и базовые пакеты"
# ============================================================
apt-get update -y
apt-get upgrade -y
apt-get install -y curl git gnupg ca-certificates ufw rsync openssl

# ============================================================
log "2/11 Swap (нужен для next build на маленьких дроплетах)"
# ============================================================
RAM_MB=$(free -m | awk '/^Mem:/{print $2}')
if [ "$RAM_MB" -lt 4000 ] && ! swapon --show | grep -q .; then
  log "RAM ${RAM_MB}MB < 4GB и swap нет — создаю /swapfile на 3G"
  fallocate -l 3G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  # чуть поджать использование swap в обычной работе
  sysctl vm.swappiness=10 >/dev/null
  grep -q 'vm.swappiness' /etc/sysctl.conf || echo 'vm.swappiness=10' >> /etc/sysctl.conf
else
  log "Swap уже есть или RAM достаточно — пропускаю"
fi

# ============================================================
log "3/11 Firewall (ufw)"
# ============================================================
ufw allow OpenSSH >/dev/null
ufw allow 'Nginx Full' >/dev/null 2>&1 || { ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; }
ufw --force enable >/dev/null
log "ufw: открыты SSH, 80, 443"

# ============================================================
log "4/11 Node.js ${NODE_MAJOR}.x + pnpm + PM2"
# ============================================================
if ! command -v node >/dev/null || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt "$NODE_MAJOR" ]; then
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
fi
log "node $(node -v)"

command -v pnpm >/dev/null || npm install -g "pnpm@${PNPM_VERSION}"
log "pnpm $(pnpm -v)"

command -v pm2 >/dev/null || npm install -g pm2
log "pm2 $(pm2 -v)"

# ============================================================
log "5/11 MongoDB ${MONGO_VERSION}"
# ============================================================
if ! command -v mongod >/dev/null; then
  # Для Ubuntu 24.04 используется репозиторий jammy (22.04) — это ок (см. DEPLOY.md)
  curl -fsSL "https://www.mongodb.org/static/pgp/server-${MONGO_VERSION}.asc" \
    | gpg --dearmor -o "/usr/share/keyrings/mongodb-server-${MONGO_VERSION}.gpg" --yes
  echo "deb [ arch=amd64,arm64 signed-by=/usr/share/keyrings/mongodb-server-${MONGO_VERSION}.gpg ] https://repo.mongodb.org/apt/ubuntu jammy/mongodb-org/${MONGO_VERSION} multiverse" \
    > "/etc/apt/sources.list.d/mongodb-org-${MONGO_VERSION}.list"
  apt-get update -y
  apt-get install -y mongodb-org
fi
systemctl enable --now mongod
# страховка: наружу мангу не светим
if grep -qE '^\s*bindIp:' /etc/mongod.conf && ! grep -qE '^\s*bindIp:\s*127\.0\.0\.1' /etc/mongod.conf; then
  warn "mongod.conf: bindIp не 127.0.0.1 — исправь руками! Монга не должна смотреть в интернет."
fi
log "MongoDB работает: $(systemctl is-active mongod)"

# ============================================================
log "6/11 nginx + certbot"
# ============================================================
apt-get install -y nginx certbot python3-certbot-nginx
systemctl enable --now nginx

# ============================================================
log "7/11 Код проекта"
# ============================================================
if [ -f "$APP_DIR/package.json" ]; then
  log "Код уже в $APP_DIR — клонирование пропускаю"
elif [ -n "$REPO_URL" ]; then
  log "Клонирую $REPO_URL → $APP_DIR"
  git clone "$REPO_URL" "$APP_DIR"
else
  warn "REPO_URL не задан и в $APP_DIR кода нет."
  warn "Залей код с локальной машины:  ./deploy/sync-local.sh root@<IP>"
  warn "…и запусти этот скрипт ещё раз — он продолжит с этого места."
  exit 0
fi
cd "$APP_DIR"

# ============================================================
log "8/11 .env"
# ============================================================
if [ -f .env ]; then
  log ".env уже существует — не трогаю"
  # Страховка: пустые креды → на логине будет «Сервер не настроен для авторизации»
  if ! grep -qE '^AUTH_USERNAME=.+' .env || ! grep -qE '^AUTH_PASSWORD=.+' .env; then
    warn "В .env ПУСТЫЕ AUTH_USERNAME/AUTH_PASSWORD — вход работать не будет!"
    warn "Заполни их:  nano $APP_DIR/.env   и перезапусти:  pm2 restart personal-trainer"
  fi
else
  if [ -z "${AUTH_USERNAME:-}" ] || [ -z "${AUTH_PASSWORD:-}" ]; then
    # Без терминала read молча запишет пустые значения — лучше упасть с инструкцией
    if [ ! -t 0 ]; then
      die "Нужны логин/пароль, а TTY нет. Либо передай переменными:
    AUTH_USERNAME=... AUTH_PASSWORD='...' bash $APP_DIR/deploy/setup-vps.sh
  либо запусти с терминалом (флаг -t):
    ssh -t root@<IP> 'bash $APP_DIR/deploy/setup-vps.sh'"
    fi
    [ -n "${AUTH_USERNAME:-}" ] || read -rp "Логин для входа в терминал (AUTH_USERNAME): " AUTH_USERNAME
    if [ -z "${AUTH_PASSWORD:-}" ]; then
      read -rsp "Пароль для входа (AUTH_PASSWORD): " AUTH_PASSWORD; echo
    fi
  fi
  { [ -n "$AUTH_USERNAME" ] && [ -n "$AUTH_PASSWORD" ]; } \
    || die "AUTH_USERNAME/AUTH_PASSWORD не могут быть пустыми"
  PAYLOAD_SECRET_GEN=$(openssl rand -hex 32)
  cat > .env <<ENV
DATABASE_URI=mongodb://127.0.0.1:27017/${DB_NAME}
PAYLOAD_SECRET=${PAYLOAD_SECRET_GEN}
NODE_ENV=production
PORT=3000
AUTH_USERNAME=${AUTH_USERNAME}
AUTH_PASSWORD=${AUTH_PASSWORD}
NEXT_TELEMETRY_DISABLED=1
# Ассистент (консоль оператора); пусто = консоль отвечает «не настроен»
ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY:-}
# Голос ассистента (ElevenLabs); пусто = системный голос браузера
ELEVENLABS_API_KEY=${ELEVENLABS_API_KEY:-}
ELEVENLABS_VOICE_ID=${ELEVENLABS_VOICE_ID:-}
ENV
  chmod 600 .env
  log ".env создан (PAYLOAD_SECRET сгенерирован автоматически)"
fi

# ============================================================
log "9/11 Установка зависимостей и сборка (это самый долгий шаг)"
# ============================================================
# CI=true: pnpm не спрашивает подтверждений (нет TTY при ssh 'bash ...')
export CI=true
pnpm install --frozen-lockfile

# На маленьких дроплетах сборка конкурирует за память с работающим
# приложением — останавливаем его на время билда (даунтайм ~5 минут).
if pm2 describe personal-trainer >/dev/null 2>&1; then
  log "Останавливаю приложение на время сборки — освобождаю память"
  pm2 stop personal-trainer || true
fi

# Добиваем осиротевшие воркеры прошлых неудачных сборок: когда OOM убивает
# родительский next build, его дочерние процессы выживают и держат память
# Только реальные node-процессы сборки, не сам скрипт (pkill -f 'next build'
# матчил бы и командную строку, содержащую этот текст)
for p in $(pgrep -f 'node .*next build' 2>/dev/null); do
  [ "$p" = "$$" ] && continue
  kill "$p" 2>/dev/null || true
done
sleep 1

log "Память перед сборкой:"
free -h | sed 's/^/    /'

# package.json разрешает v8 кучу до 8GB — на VPS это прямой путь к OOM
# (билд умирает молча с exit 1). Зовём next напрямую с разумным лимитом.
NODE_OPTIONS="--no-deprecation --max-old-space-size=2048" pnpm exec next build

log "Миграции Payload (сид групп мышц и т.п.)"
pnpm payload migrate || warn "Миграции не прошли — прогони вручную: cd $APP_DIR && pnpm payload migrate"

# ============================================================
log "10/11 PM2: запуск и автозапуск при ребуте"
# ============================================================
mkdir -p logs
if pm2 describe personal-trainer >/dev/null 2>&1; then
  pm2 restart personal-trainer
else
  pm2 start ecosystem.config.cjs
fi
pm2 save
pm2 startup systemd -u root --hp /root >/dev/null || true
log "PM2: $(pm2 pid personal-trainer 2>/dev/null || echo '?') — личный терминал запущен на :3000"

# ============================================================
log "11/11 nginx reverse proxy"
# ============================================================
SERVER_NAME="${DOMAIN:-_}"
NGINX_SITE="/etc/nginx/sites-available/personal-trainer"
cat > "$NGINX_SITE" <<NGINX
server {
    listen 80;
    server_name ${SERVER_NAME};

    # фото тела и медиа бывают большими
    client_max_body_size 100M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache_bypass \$http_upgrade;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }
}
NGINX
ln -sf "$NGINX_SITE" /etc/nginx/sites-enabled/personal-trainer
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

if [ -n "$DOMAIN" ] && [ -n "$EMAIL" ]; then
  log "TLS: получаю сертификат для ${DOMAIN} (DNS уже должен указывать на этот сервер!)"
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --redirect \
    || warn "certbot не смог — проверь, что A-запись ${DOMAIN} указывает на IP сервера, и запусти: certbot --nginx -d ${DOMAIN}"
elif [ -n "$DOMAIN" ]; then
  warn "DOMAIN задан, а EMAIL нет — TLS пропущен. Запусти потом: certbot --nginx -d ${DOMAIN}"
else
  warn "Домен не задан: терминал доступен по http://<IP> БЕЗ шифрования."
  warn "Логин/пароль будут ходить открытым текстом. Заведи домен и перезапусти с DOMAIN=... EMAIL=..."
fi

# ============================================================
log "12/12 Перевод приложения с root на непривилегированного пользователя"
# ============================================================
if [ -f "$APP_DIR/deploy/migrate-nonroot.sh" ]; then
  bash "$APP_DIR/deploy/migrate-nonroot.sh" \
    || warn "migrate-nonroot не прошёл — приложение осталось под root. Прогони вручную позже."
else
  warn "deploy/migrate-nonroot.sh не найден — приложение работает под root."
fi

# ============================================================
echo
log "=============================================="
log " ГОТОВО. Личный терминал развёрнут."
log "=============================================="
IP_ADDR=$(hostname -I | awk '{print $1}')
if [ -n "$DOMAIN" ]; then
  log " URL:        https://${DOMAIN}"
else
  log " URL:        http://${IP_ADDR}"
fi
log " Код:        $APP_DIR (владелец — appuser, не root)"
log " Логи:       su - appuser -c 'pm2 logs personal-trainer'"
log " Рестарт:    su - appuser -c 'pm2 restart personal-trainer'"
log " Обновление: bash $APP_DIR/deploy/update.sh"
log ""
log " Перенос данных с локальной машины:"
log "   локально:  pnpm db:export        # создаст backups/${DB_NAME}_*.tar.gz"
log "   локально:  scp backups/${DB_NAME}_*.tar.gz root@${IP_ADDR}:/tmp/"
log "   на VPS:    cd $APP_DIR && ./scripts/import-db.sh /tmp/${DB_NAME}_*.tar.gz"
log "   медиа:     rsync -avz media/ root@${IP_ADDR}:$APP_DIR/media/  (локально)"
