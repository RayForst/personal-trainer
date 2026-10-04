#!/usr/bin/env bash
#
# Полный деплой с локальной машины одной командой:
#   1) rsync кода на VPS (deploy/sync-local.sh)
#   2) сборка и рестарт на сервере (deploy/update.sh)
#
# Использование:
#   pnpm deploy:vps            # только код
#   pnpm deploy:vps:media      # код + локальные медиа-файлы
#
# Сервер по умолчанию зашит ниже; переопределить можно переменной:
#   DEPLOY_TARGET=root@1.2.3.4 pnpm deploy:vps

set -euo pipefail

TARGET="${DEPLOY_TARGET:-root@134.122.87.194}"
APP_DIR="${APP_DIR:-/opt/personal-trainer}"
WITH_MEDIA="${1:-}"

cd "$(dirname "$0")/.."

echo "🚀 Деплой на ${TARGET}:${APP_DIR}"

if [ "$WITH_MEDIA" = "--with-media" ]; then
  ./deploy/sync-local.sh "$TARGET"
else
  ./deploy/sync-local.sh "$TARGET" --no-media
fi

echo ""
echo "🔧 Сборка и рестарт на сервере (~5 минут)..."
ssh "$TARGET" "bash ${APP_DIR}/deploy/update.sh"

echo ""
echo "✅ Деплой завершён."
