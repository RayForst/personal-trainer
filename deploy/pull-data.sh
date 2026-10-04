#!/usr/bin/env bash
#
# СЕРВЕРНЫЕ ДАННЫЕ → ЛОКАЛЬНО (база MongoDB + медиа-файлы).
# Запускать локально:  pnpm data:pull
#
# ⚠️  ПЕРЕЗАПИСЫВАЕТ локальную базу серверной копией!
# Страховка: перед перезаписью локальная база автоматически
# бэкапится в ./backups/.
#
# Используй ПЕРЕД локальным редактированием данных, если уже
# вносил что-то с телефона — иначе затрёшь свежие записи при push.

set -euo pipefail

TARGET="${DEPLOY_TARGET:-root@134.122.87.194}"
APP_DIR="${APP_DIR:-/opt/personal-trainer}"
DB_NAME="${DB_NAME:-personal-trainer}"

cd "$(dirname "$0")/.."

echo "📦 1/5 Экспорт базы НА СЕРВЕРЕ..."
ssh "$TARGET" "cd $APP_DIR && ./scripts/export-db.sh $DB_NAME localhost 27017 ./backups >/dev/null"
REMOTE_ARCHIVE=$(ssh "$TARGET" "cd $APP_DIR && ls -t backups/${DB_NAME}_*.tar.gz | head -1")
echo "    Архив на сервере: $REMOTE_ARCHIVE"

echo ""
echo "⬇️  2/5 Скачивание архива..."
mkdir -p backups
scp "$TARGET:$APP_DIR/$REMOTE_ARCHIVE" backups/
LOCAL_COPY="backups/$(basename "$REMOTE_ARCHIVE")"

echo ""
echo "🛟 3/5 Страховочный бэкап ЛОКАЛЬНОЙ базы..."
bash scripts/export-db.sh "$DB_NAME" localhost 27017 ./backups >/dev/null
echo "    Сохранён: $(ls -t backups/${DB_NAME}_*.tar.gz | head -1)"

echo ""
echo "🗄  4/5 Импорт в локальную базу (спросит подтверждение — это перезапись!)..."
bash scripts/import-db.sh "$LOCAL_COPY"

echo ""
echo "🖼  5/5 Медиа-файлы (сервер → локально, добавлением)..."
rsync -avz "$TARGET:$APP_DIR/media/" media/

echo ""
echo "✅ Локальная копия синхронизирована с сервером."
echo "   Отредактируешь данные — обратно: pnpm data:push"
