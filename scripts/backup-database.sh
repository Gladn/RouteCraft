#!/usr/bin/env sh
set -eu

PROJECT_DIR="${ROUTECRAFT_PROJECT_DIR:-/opt/routecraft}"
MAPS_DIR="${ROUTECRAFT_MAPS_PATH:-/data/routecraft/maps}"
BACKUPS_DIR="${ROUTECRAFT_BACKUPS_PATH:-/data/routecraft/backups}"
RETENTION_DAYS="${ROUTECRAFT_BACKUP_RETENTION_DAYS:-14}"

if [ -e "$MAPS_DIR/.map-updater.lock" ]; then
  echo "Backup отложен: map updater сейчас использует диск." >&2
  exit 2
fi

cd "$PROJECT_DIR"
if docker compose version >/dev/null 2>&1; then
  docker compose exec -T routecraft node /app/scripts/backup-database.mjs
else
  docker-compose exec -T routecraft node /app/scripts/backup-database.mjs
fi

find "$BACKUPS_DIR" -maxdepth 1 -type f -name 'routecraft-*.db' -mtime "+$RETENTION_DAYS" -delete
echo "Консистентная резервная копия SQLite создана; retention: $RETENTION_DAYS дней."
