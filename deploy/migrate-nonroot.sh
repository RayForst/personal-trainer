#!/usr/bin/env bash
#
# ============================================================
#  Перевод приложения с root на непривилегированного пользователя
# ============================================================
#  Запускать НА СЕРВЕРЕ под root, разово:
#    bash /opt/personal-trainer/deploy/migrate-nonroot.sh
#
#  Идемпотентно: повторный запуск ничего не ломает.
#  После этого будущий RCE в приложении не даёт мгновенный root.
#
#  nginx/mongo/certbot не трогаем — они и должны быть системными.
#  Порт 3000 > 1024, поэтому непривилегированный юзер его слушает без проблем.
# ============================================================

set -euo pipefail
APP_DIR="${APP_DIR:-/opt/personal-trainer}"
APP_USER="${APP_USER:-appuser}"
GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'
log()  { echo -e "${GREEN}[NONROOT]${NC} $*"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $*"; }
die()  { echo -e "${RED}[FAIL]${NC} $*"; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Запускай под root"
[ -f "$APP_DIR/ecosystem.config.cjs" ] || die "Нет $APP_DIR/ecosystem.config.cjs — это точно каталог приложения?"

# ------------------------------------------------------------
log "1/6 Пользователь $APP_USER"
# ------------------------------------------------------------
if ! id "$APP_USER" &>/dev/null; then
  useradd -m -s /bin/bash "$APP_USER"
  passwd -l "$APP_USER" >/dev/null   # без пароля: только su из root / ключ
  log "Создан $APP_USER (парольный вход заблокирован)"
else
  log "$APP_USER уже есть"
fi

# ------------------------------------------------------------
log "2/6 Останавливаю приложение под root и убираю root-автозапуск PM2"
# ------------------------------------------------------------
pm2 delete personal-trainer 2>/dev/null || true
pm2 save --force 2>/dev/null || true
systemctl disable --now pm2-root 2>/dev/null || true
rm -f /etc/systemd/system/pm2-root.service
systemctl daemon-reload 2>/dev/null || true
pm2 kill 2>/dev/null || true   # гасим root-демон PM2

# ------------------------------------------------------------
log "3/6 Передаю каталог приложения пользователю $APP_USER"
# ------------------------------------------------------------
chown -R "$APP_USER":"$APP_USER" "$APP_DIR"
# .env остаётся приватным
chmod 600 "$APP_DIR/.env" 2>/dev/null || true

# ------------------------------------------------------------
log "4/6 Запускаю приложение под $APP_USER"
# ------------------------------------------------------------
su - "$APP_USER" -c "cd '$APP_DIR' && pm2 start ecosystem.config.cjs && pm2 save"

# ------------------------------------------------------------
log "5/6 Автозапуск при ребуте для $APP_USER"
# ------------------------------------------------------------
pm2 startup systemd -u "$APP_USER" --hp "/home/$APP_USER" >/dev/null 2>&1 || \
  { pm2 startup systemd -u "$APP_USER" --hp "/home/$APP_USER" | grep -E '^sudo ' | bash || true; }
systemctl enable "pm2-$APP_USER" >/dev/null 2>&1 || true
log "systemd-юнит pm2-$APP_USER включён"

# ------------------------------------------------------------
log "6/6 Проверка"
# ------------------------------------------------------------
sleep 4
if curl -sf -o /dev/null http://127.0.0.1:3000/login; then
  log "OK — приложение отвечает на :3000 под пользователем $APP_USER"
else
  warn "Приложение пока не отвечает — смотри логи:"
  warn "  su - $APP_USER -c 'pm2 logs personal-trainer --lines 40'"
  warn "Откат на root при необходимости:"
  warn "  cd $APP_DIR && pm2 start ecosystem.config.cjs && pm2 save && pm2 startup systemd -u root --hp /root"
  die "Апп не поднялся под $APP_USER"
fi

# лишних node-процессов под root быть не должно (кроме mongod)
LEFT=$(ps -u root -o comm= 2>/dev/null | grep -E 'PM2|^node' | grep -v mongod || true)
[ -z "$LEFT" ] && log "Под root процессов приложения не осталось" || warn "Под root ещё висит: $LEFT"

echo
log "=============================================="
log " ГОТОВО. Приложение работает под $APP_USER, не под root."
log "=============================================="
log " Логи:    su - $APP_USER -c 'pm2 logs personal-trainer'"
log " Статус:  su - $APP_USER -c 'pm2 list'"
