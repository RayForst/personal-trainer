#!/usr/bin/env bash
#
# ============================================================
#  ХАРДЕНИНГ VPS — запускать ПОСЛЕ setup-vps.sh на свежем сервере
# ============================================================
#  Закрывает то, что оставили на дефолтах DO и что, скорее всего,
#  и привело к прошлому взлому (майнер + сканер-червь).
#
#  Запуск под root (из СВЕЖЕЙ ssh-сессии):
#    bash /opt/personal-trainer/deploy/harden.sh
#
#  ВАЖНО: отключение пароля по SSH и рестарт sshd — САМЫЙ ПОСЛЕДНИЙ шаг.
#  Если сессия при этом отвалится — fail2ban / Mongo-bind / firewall /
#  авто-обновления уже применены. Скрипт идемпотентен, можно перезапускать.
#
#  ⚠️  Убедись, что заходишь по КЛЮЧУ (ssh root@IP пускает без пароля),
#      иначе после отключения пароля запрёшь себя.
# ============================================================

set -euo pipefail
GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'
log()  { echo -e "${GREEN}[HARDEN]${NC} $*"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $*"; }
die()  { echo -e "${RED}[FAIL]${NC} $*"; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Запускай под root"
export DEBIAN_FRONTEND=noninteractive

# ---- Проверка: есть ли ключ, чтобы не запереть себя ----
if [ ! -s /root/.ssh/authorized_keys ]; then
  die "В /root/.ssh/authorized_keys нет ключей. Сначала добавь свой SSH-ключ — иначе после отключения пароля потеряешь доступ."
fi

# ============================================================
log "1/5 fail2ban: бан за брутфорс SSH"
# ============================================================
apt-get update -y >/dev/null
apt-get install -y fail2ban >/dev/null
cat > /etc/fail2ban/jail.local <<'CFG'
[sshd]
enabled = true
maxretry = 4
findtime = 10m
bantime = 1h
CFG
systemctl enable --now fail2ban
systemctl restart fail2ban
log "fail2ban активен"

# ============================================================
log "2/5 MongoDB: жёстко слушать только 127.0.0.1"
# ============================================================
if [ -f /etc/mongod.conf ]; then
  if grep -qE '^\s*bindIp:' /etc/mongod.conf; then
    sed -i -E 's/^(\s*bindIp:).*/\1 127.0.0.1/' /etc/mongod.conf
  else
    printf '\nnet:\n  bindIp: 127.0.0.1\n' >> /etc/mongod.conf
  fi
  systemctl restart mongod
  if ss -tlnp 2>/dev/null | grep -qE '0\.0\.0\.0:27017|:::27017'; then
    warn "27017 всё ещё слушается наружу — проверь /etc/mongod.conf вручную!"
  else
    log "Mongo слушает только localhost"
  fi
else
  warn "/etc/mongod.conf не найден — пропускаю"
fi

# ============================================================
log "3/5 Firewall: наружу только SSH + HTTP/HTTPS"
# ============================================================
ufw allow OpenSSH >/dev/null 2>&1 || ufw allow 22/tcp >/dev/null
ufw allow 'Nginx Full' >/dev/null 2>&1 || { ufw allow 80/tcp; ufw allow 443/tcp; } >/dev/null
ufw --force enable >/dev/null
log "ufw активен"

# ============================================================
log "4/5 Автоматические security-обновления"
# ============================================================
apt-get install -y unattended-upgrades >/dev/null
dpkg-reconfigure -f noninteractive unattended-upgrades >/dev/null 2>&1 || true
systemctl enable --now unattended-upgrades 2>/dev/null || true
log "unattended-upgrades включены"

# ============================================================
log "5/5 SSH: только по ключу (ПОСЛЕДНИМ — может оборвать сессию)"
# ============================================================
SSHD_DROPIN=/etc/ssh/sshd_config.d/99-hardening.conf
cat > "$SSHD_DROPIN" <<'CFG'
PasswordAuthentication no
KbdInteractiveAuthentication no
ChallengeResponseAuthentication no
PermitRootLogin prohibit-password
PermitEmptyPasswords no
MaxAuthTries 3
CFG
sshd -t && { systemctl restart ssh 2>/dev/null || systemctl restart sshd; }
log "Парольный вход по SSH отключён (только ключи)"

echo
log "=============================================="
log " ХАРДЕНИНГ ЗАВЕРШЁН"
log "=============================================="
log "Готово. Сессия при рестарте sshd не рвётся — просто убедись, что новый вход ssh root@IP работает."
warn "Если вдруг не пускает (сломан ключ) — откат: rm ${SSHD_DROPIN} && systemctl restart ssh"
