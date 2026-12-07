#!/usr/bin/env bash
#
# Полный деплой с локальной машины одной командой:
#   1) сборка ЛОКАЛЬНО, в отдельный каталог .next-deploy/ (dev-сервер и его .next не трогаем)
#   2) rsync кода на VPS (deploy/sync-local.sh)
#   3) rsync готовой сборки на VPS — в .next-incoming/, рядом с работающей
#   4) на сервере: зависимости, миграции, подмена сборки, рестарт (deploy/activate.sh)
#
# Всё это время приложение работает на старой сборке; простой — только рестарт
# PM2 (секунды). Если новая сборка не поднялась, activate.sh сам возвращает
# предыдущую. Если локальная сборка упала — до сервера дело вообще не доходит.
#
# Использование:
#   pnpm deploy:vps            # только код
#   pnpm deploy:vps:media      # код + локальные медиа-файлы
#   pnpm deploy:vps:remote     # по-старому: сборка на сервере (deploy/update.sh),
#                              # сайт лежит всю сборку, ~10 минут — запасной путь
#
# Сервер по умолчанию зашит ниже; переопределить можно переменной:
#   DEPLOY_TARGET=root@1.2.3.4 pnpm deploy:vps

set -euo pipefail

TARGET="${DEPLOY_TARGET:-root@134.122.87.194}"
APP_DIR="${APP_DIR:-/opt/personal-trainer}"
# Каталог локальной сборки для деплоя; next.config.mjs берёт его из NEXT_DIST_DIR
BUILD_DIR=".next-deploy"

WITH_MEDIA=0
REMOTE_BUILD=0
for arg in "$@"; do
  case "$arg" in
    --with-media) WITH_MEDIA=1 ;;
    --remote-build) REMOTE_BUILD=1 ;;
    *) echo "Неизвестный аргумент: $arg (есть --with-media и --remote-build)"; exit 1 ;;
  esac
done

cd "$(dirname "$0")/.."

echo "🚀 Деплой на ${TARGET}:${APP_DIR}"

if [ "$REMOTE_BUILD" = "0" ]; then
  echo ""
  echo "🔨 Локальная сборка → ${BUILD_DIR}/"
  NEXT_DIST_DIR="$BUILD_DIR" pnpm build
  [ -f "$BUILD_DIR/BUILD_ID" ] || { echo "❌ Сборка не создала ${BUILD_DIR}/BUILD_ID"; exit 1; }
  # Сгенерированные типы нужны только самой сборке; оставленные, они устаревают
  # и ломают локальный tsc (tsconfig включает .next-deploy/types)
  rm -rf "$BUILD_DIR/types"
fi

echo ""
if [ "$WITH_MEDIA" = "1" ]; then
  ./deploy/sync-local.sh "$TARGET"
else
  ./deploy/sync-local.sh "$TARGET" --no-media
fi

if [ "$REMOTE_BUILD" = "1" ]; then
  echo ""
  echo "🔧 Сборка и рестарт на сервере (~10 минут, сайт в это время недоступен)..."
  ssh "$TARGET" "bash ${APP_DIR}/deploy/update.sh"
else
  echo ""
  echo "→ Сборка $(cat "$BUILD_DIR/BUILD_ID") → ${TARGET}:${APP_DIR}/.next-incoming"
  # cache — кэш webpack (сотни МБ), standalone — копия node_modules под macOS:
  # серверу не нужно ни то, ни другое
  rsync -az --delete \
    --exclude '/cache' \
    --exclude '/standalone' \
    --exclude '/trace' \
    --exclude '/types' \
    "${BUILD_DIR}/" "${TARGET}:${APP_DIR}/.next-incoming/"

  echo ""
  echo "🔧 Включение сборки на сервере..."
  ssh "$TARGET" "bash ${APP_DIR}/deploy/activate.sh"
fi

echo ""
echo "✅ Деплой завершён."
