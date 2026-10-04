#!/usr/bin/env bash
#
# ЛОКАЛЬНЫЕ ДАННЫЕ → СЕРВЕР (база MongoDB + медиа-файлы).
# Запускать локально:  pnpm data:push
#
# ⚠️  ПЕРЕЗАПИСЫВАЕТ базу на сервере локальной копией!
# Страховка: перед перезаписью серверная база автоматически
# бэкапится на сервере в /opt/personal-trainer/backups/.
#
# Сервер по умолчанию зашит ниже; переопределить:
#   DEPLOY_TARGET=root@1.2.3.4 pnpm data:push

set -euo pipefail

TARGET="${DEPLOY_TARGET:-root@134.122.87.194}"
APP_DIR="${APP_DIR:-/opt/personal-trainer}"
DB_NAME="${DB_NAME:-personal-trainer}"

cd "$(dirname "$0")/.."

echo "📦 1/5 Экспорт локальной базы..."
bash scripts/export-db.sh "$DB_NAME" localhost 27017 ./backups
ARCHIVE=$(ls -t backups/${DB_NAME}_*.tar.gz | head -1)
echo "    Архив: $ARCHIVE"

echo ""
echo "🛟 2/5 Страховочный бэкап СЕРВЕРНОЙ базы (на сервере, в ${APP_DIR}/backups)..."
ssh "$TARGET" "cd $APP_DIR && ./scripts/export-db.sh $DB_NAME localhost 27017 ./backups >/dev/null && ls -t backups/${DB_NAME}_*.tar.gz | head -1 | xargs -I{} echo '    Сохранён: {}'"

echo ""
echo "⬆️  3/5 Заливка архива на сервер..."
scp "$ARCHIVE" "$TARGET:/tmp/"
REMOTE_ARCHIVE="/tmp/$(basename "$ARCHIVE")"

echo ""
echo "🗄  4/5 Импорт на сервере (спросит подтверждение — это перезапись!)..."
ssh -t "$TARGET" "cd $APP_DIR && ./scripts/import-db.sh $REMOTE_ARCHIVE && rm -f $REMOTE_ARCHIVE && pm2 restart personal-trainer"

echo ""
echo "🖼  5/5 Медиа-файлы (локальные → сервер, добавлением, ничего не удаляя)..."
if [ -d media ]; then
  rsync -avz media/ "$TARGET:$APP_DIR/media/"
fi

echo ""
echo "✅ Данные на сервере. Если что-то пошло не так — на сервере лежит"
echo "   страховочный бэкап: ${APP_DIR}/backups/ (восстановить: ./scripts/import-db.sh <архив>)"
