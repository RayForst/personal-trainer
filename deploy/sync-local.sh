#!/usr/bin/env bash
#
# Заливка кода с ЛОКАЛЬНОЙ машины на VPS через rsync (без git-remote).
# Запускать ЛОКАЛЬНО из корня проекта:
#
#   ./deploy/sync-local.sh root@164.90.xxx.xxx            # код + локальные медиа
#   ./deploy/sync-local.sh root@164.90.xxx.xxx --no-media # только код
#
# После заливки на сервере:
#   первый раз:  bash /opt/personal-trainer/deploy/setup-vps.sh
#   обновление:  bash /opt/personal-trainer/deploy/update.sh

set -euo pipefail

TARGET="${1:-}"
[ -n "$TARGET" ] || { echo "Использование: ./deploy/sync-local.sh root@<IP> [--no-media]"; exit 1; }
APP_DIR="${APP_DIR:-/opt/personal-trainer}"

SYNC_MEDIA=1
[ "${2:-}" = "--no-media" ] && SYNC_MEDIA=0

cd "$(dirname "$0")/.."

echo "→ Код → ${TARGET}:${APP_DIR}"
# ВАЖНО: без --delete по умолчанию, чтобы случайно не снести серверные
# media/ и .env. Исключаем всё тяжёлое и серверное.
rsync -avz \
  --exclude '.git' \
  --exclude 'node_modules' \
  --exclude '.next' \
  --exclude '.next-deploy' \
  --exclude 'logs' \
  --exclude 'backups' \
  --exclude '.env' \
  --exclude 'test.env' \
  --exclude 'media' \
  --exclude '.claude' \
  --exclude '.DS_Store' \
  ./ "${TARGET}:${APP_DIR}/"

if [ "$SYNC_MEDIA" = "1" ] && [ -d media ]; then
  echo "→ Медиа (загруженные файлы) → ${TARGET}:${APP_DIR}/media"
  rsync -avz media/ "${TARGET}:${APP_DIR}/media/"
fi

echo ""
echo "✅ Залито. Дальше на сервере:"
echo "   первый раз:  ssh ${TARGET} 'bash ${APP_DIR}/deploy/setup-vps.sh'"
echo "   обновление:  ssh ${TARGET} 'bash ${APP_DIR}/deploy/update.sh'"
