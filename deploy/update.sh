#!/usr/bin/env bash
#
# Обновление личного терминала на VPS (запускать НА СЕРВЕРЕ под root).
#
#   bash /opt/personal-trainer/deploy/update.sh
#
# Приложение работает под непривилегированным пользователем appuser,
# поэтому сборку и рестарт PM2 делаем от его имени (см. migrate-nonroot.sh).

set -euo pipefail

APP_DIR="${APP_DIR:-/opt/personal-trainer}"
APP_USER="${APP_USER:-appuser}"
GREEN='\033[0;32m'; YELLOW='\033[1;33m'; NC='\033[0m'
log()  { echo -e "${GREEN}[UPDATE]${NC} $*"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $*"; }

cd "$APP_DIR"

if [ -d .git ]; then
  log "git pull"
  git pull --ff-only
else
  warn "Не git-репозиторий — предполагаю, что код уже залит rsync-ом"
fi

# Код приезжает rsync-ом от root → вернём владение приложению,
# иначе сборка под appuser не сможет писать в каталог.
if id "$APP_USER" &>/dev/null; then
  log "Возвращаю владение $APP_DIR пользователю $APP_USER"
  chown -R "$APP_USER":"$APP_USER" "$APP_DIR"
  RUNNER=("su" "-" "$APP_USER" "-c")
else
  warn "Пользователь $APP_USER не найден — работаю под root."
  warn "Переведи приложение на non-root: bash $APP_DIR/deploy/migrate-nonroot.sh"
  RUNNER=("bash" "-c")
fi

log "Установка + сборка + миграции + рестарт (под $APP_USER)"
# Сборка с лимитом кучи 2GB (в package.json 8GB — на VPS это OOM),
# приложение на время сборки останавливаем ради памяти.
"${RUNNER[@]}" "set -e
  cd '$APP_DIR'
  # CI=true: pnpm без TTY иначе падает с ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY,
  # когда решает пересоздать node_modules (после смены владельца/версии)
  export CI=true
  pnpm install --frozen-lockfile
  pm2 stop personal-trainer >/dev/null 2>&1 || true
  # Добиваем осиротевшие сборки. ВАЖНО: не 'pkill -f next build' — этот текст
  # есть в командной строке нашего же su -c \"...\" → pkill убил бы сам скрипт (143).
  # Ищем только реальные node-процессы next build и не трогаем себя/предков.
  for p in \$(pgrep -f 'node .*next build' 2>/dev/null); do
    [ \"\$p\" = \"\$\$\" ] && continue
    [ \"\$p\" = \"\$PPID\" ] && continue
    kill \"\$p\" 2>/dev/null || true
  done
  sleep 1
  NODE_OPTIONS='--no-deprecation --max-old-space-size=2048' pnpm exec next build
  pnpm payload migrate || echo '[WARN] миграции Payload не прошли — проверь вручную'
  pm2 restart personal-trainer --update-env || pm2 start ecosystem.config.cjs
  pm2 save"

log "Готово."
log "Логи:   su - $APP_USER -c 'pm2 logs personal-trainer --lines 50'"
log "Статус: su - $APP_USER -c 'pm2 list'"
