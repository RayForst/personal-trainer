#!/usr/bin/env bash
#
# Включение уже залитой сборки на VPS (запускать НА СЕРВЕРЕ под root).
# Вызывается из deploy/push.sh после rsync кода и сборки:
#
#   bash /opt/personal-trainer/deploy/activate.sh
#
# Сборка сделана локально и лежит в .next-incoming/. Пока ставятся зависимости
# и идут миграции, приложение продолжает работать на старой .next/ — простой
# равен одному рестарту PM2 (секунды), а не всей сборке.
#
# Каталоги на сервере:
#   .next/           — работающая сборка
#   .next-incoming/  — сюда rsync кладёт новую (остаётся между деплоями,
#                      чтобы следующая заливка была инкрементальной)
#   .next-prev/      — предыдущая сборка, для отката
#   .next-failed/    — сборка, которая не поднялась (для разбора)
#
# Если новая сборка не ответила на проверку — возвращаем .next-prev/ и выходим
# с ошибкой. Откатывается только сборка: код и node_modules остаются новыми.

set -euo pipefail

APP_DIR="${APP_DIR:-/opt/personal-trainer}"
APP_USER="${APP_USER:-appuser}"
PM2_APP="${PM2_APP:-personal-trainer}"
INCOMING=".next-incoming"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-60}"
GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'
log()  { echo -e "${GREEN}[ACTIVATE]${NC} $*"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $*"; }
die()  { echo -e "${RED}[ERROR]${NC} $*" >&2; exit 1; }

cd "$APP_DIR"

[ -f "$INCOMING/BUILD_ID" ] || die "Нет залитой сборки ($APP_DIR/$INCOMING/BUILD_ID). Запускай деплой через pnpm deploy:vps."

# Код приезжает rsync-ом от root, а приложение работает под appuser:
# возвращаем владение и дальше выполняем этот же скрипт от его имени
# (PM2 у каждого пользователя свой).
if [ "$(id -u)" = "0" ]; then
  if id "$APP_USER" &>/dev/null; then
    log "Возвращаю владение $APP_DIR пользователю $APP_USER"
    chown -R "$APP_USER":"$APP_USER" "$APP_DIR"
    exec su - "$APP_USER" -c "APP_DIR='$APP_DIR' PM2_APP='$PM2_APP' HEALTH_TIMEOUT='$HEALTH_TIMEOUT' bash '$APP_DIR/deploy/activate.sh'"
  fi
  warn "Пользователь $APP_USER не найден — работаю под root."
  warn "Переведи приложение на non-root: bash $APP_DIR/deploy/migrate-nonroot.sh"
fi

NEW_ID="$(cat "$INCOMING/BUILD_ID")"
OLD_ID="$(cat .next/BUILD_ID 2>/dev/null || echo 'нет')"

if [ "$NEW_ID" = "$OLD_ID" ]; then
  log "Сборка $NEW_ID уже включена — делать нечего."
  exit 0
fi

PORT="$(grep -E '^PORT=' .env 2>/dev/null | tail -1 | cut -d= -f2 | tr -d "\"' " || true)"
PORT="${PORT:-3000}"
HEALTH_URL="http://127.0.0.1:${PORT}/login"

now_ms() {
  if [ -n "${EPOCHREALTIME:-}" ]; then
    local t="${EPOCHREALTIME/[.,]/}" # микросекунды без разделителя
    echo $(( t / 1000 ))
  else
    echo $(( $(date +%s) * 1000 ))
  fi
}

# Ждём, пока приложение ответит 200 на странице логина (она не требует сессии)
wait_healthy() {
  local deadline=$(( $(date +%s) + HEALTH_TIMEOUT ))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    if [ "$(curl -s -o /dev/null -m 5 -w '%{http_code}' "$HEALTH_URL" || true)" = "200" ]; then
      return 0
    fi
    sleep 0.5
  done
  return 1
}

restart_app() {
  pm2 restart "$PM2_APP" --update-env || pm2 start ecosystem.config.cjs
}

# --- Всё, что ниже до «подмены», приложение переживает на старой сборке ---

# CI=true: pnpm без TTY иначе падает с ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY,
# когда решает пересоздать node_modules (после смены владельца/версии)
export CI=true
log "Зависимости"
pnpm install --frozen-lockfile

log "Готовлю новую сборку рядом с работающей"
rm -rf .next-new .next-prev
cp -a "$INCOMING" .next-new

log "Миграции Payload"
pnpm payload migrate || warn "миграции Payload не прошли — проверь вручную"

# --- Подмена: с этого момента и до ответа новой сборки сайт недоступен ---

log "Подмена сборки: $OLD_ID → $NEW_ID"
T0="$(now_ms)"
if [ -d .next ]; then mv .next .next-prev; fi
mv .next-new .next
restart_app

if wait_healthy; then
  T1="$(now_ms)"
  DOWN_MS=$(( T1 - T0 ))
  pm2 save
  log "Новая сборка отвечает. Простой ≈ $(( DOWN_MS / 1000 )).$(( DOWN_MS % 1000 / 100 )) с"
  log "Логи:   pm2 logs $PM2_APP --lines 50   (под $APP_USER)"
  exit 0
fi

# --- Откат ---

warn "Новая сборка не ответила за ${HEALTH_TIMEOUT} с ($HEALTH_URL). Последние строки лога:"
pm2 logs "$PM2_APP" --lines 30 --nostream || true

rm -rf .next-failed
mv .next .next-failed
if [ -d .next-prev ]; then
  warn "Возвращаю предыдущую сборку ($OLD_ID)"
  mv .next-prev .next
  restart_app
  if wait_healthy; then
    warn "Откат выполнен: сайт работает на предыдущей сборке."
  else
    warn "Предыдущая сборка тоже не отвечает — смотри pm2 logs $PM2_APP."
  fi
else
  warn "Предыдущей сборки нет — откатываться не на что."
fi
die "Сборка $NEW_ID не включена, она оставлена в $APP_DIR/.next-failed для разбора."
