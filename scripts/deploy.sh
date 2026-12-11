#!/usr/bin/env bash
set -Eeuo pipefail

PROJECT_DIR="${ROUTECRAFT_PROJECT_DIR:-/opt/routecraft}"
MAPS_DIR="${ROUTECRAFT_MAPS_PATH:-/data/routecraft/maps}"
DB_DIR="${ROUTECRAFT_DB_DIR:-/data/routecraft/db}"
BACKUPS_DIR="${ROUTECRAFT_BACKUPS_PATH:-/data/routecraft/backups}"
LOCAL_BASE_URL="${ROUTECRAFT_LOCAL_BASE_URL:-http://127.0.0.1}"
UPDATE_MAPS=0
SKIP_BUILD=0

usage() {
  echo "Использование: $0 [--update-maps] [--skip-build]"
}

for argument in "$@"; do
  case "$argument" in
    --update-maps) UPDATE_MAPS=1 ;;
    --skip-build) SKIP_BUILD=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Неизвестный параметр: $argument" >&2; usage >&2; exit 2 ;;
  esac
done

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker не установлен или недоступен в PATH." >&2
  exit 1
fi
if docker compose version >/dev/null 2>&1; then
  COMPOSE=(docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE=(docker-compose)
else
  echo "Не найден ни docker compose, ни docker-compose." >&2
  exit 1
fi

cd "$PROJECT_DIR"
for directory in "$DB_DIR" "$MAPS_DIR" "$MAPS_DIR/kz" "$BACKUPS_DIR"; do
  if [ ! -d "$directory" ]; then
    echo "Ожидаемый host-каталог отсутствует: $directory" >&2
    exit 1
  fi
done

if [ "$(id -u)" -eq 0 ]; then
  chown -R 1001:1001 "$DB_DIR" "$MAPS_DIR" "$BACKUPS_DIR"
fi
for directory in "$DB_DIR" "$MAPS_DIR" "$BACKUPS_DIR"; do
  if [ ! -w "$directory" ]; then
    echo "Каталог недоступен для записи: $directory. Назначьте владельца UID:GID 1001:1001." >&2
    exit 1
  fi
done

available_kb="$(awk '/^MemAvailable:/ { print $2; exit }' /proc/meminfo)"
if [ -z "$available_kb" ] || [ "$available_kb" -lt 716800 ]; then
  echo "Недостаточно свободной RAM для безопасного deployment: ${available_kb:-unknown} KiB." >&2
  exit 1
fi
free_disk_kb="$(df -Pk "$MAPS_DIR" | awk 'NR==2 { print $4 }')"
if [ -z "$free_disk_kb" ] || [ "$free_disk_kb" -lt 2097152 ]; then
  echo "Для deployment требуется минимум 2 GiB свободного диска; доступно ${free_disk_kb:-unknown} KiB." >&2
  exit 1
fi

echo "Compose: ${COMPOSE[*]}"
echo "Доступная RAM: $((available_kb / 1024)) MiB; свободный диск: $((free_disk_kb / 1024)) MiB."

worker_was_running=0
if "${COMPOSE[@]}" ps --status running --services 2>/dev/null | grep -qx map-worker; then
  worker_was_running=1
elif "${COMPOSE[@]}" ps --services --filter status=running 2>/dev/null | grep -qx map-worker; then
  # Compatibility with docker-compose v1.
  worker_was_running=1
fi

restore_worker() {
  if [ "$worker_was_running" -eq 1 ]; then
    echo "Восстанавливаю map-worker после прерванного deployment..." >&2
    "${COMPOSE[@]}" up -d map-worker || true
  fi
}

trap restore_worker EXIT

# Heavy map extraction must not compete with Docker builds or the regional updater.
"${COMPOSE[@]}" stop map-worker >/dev/null 2>&1 || true

if [ "$SKIP_BUILD" -eq 0 ]; then
  echo "Собираю приложение в отдельном ограниченном по heap шаге..."
  "${COMPOSE[@]}" build routecraft
  echo "Собираю служебный updater после завершения сборки приложения..."
  "${COMPOSE[@]}" --profile maps build map-updater
  echo "Собираю последовательный worker маршрутных карт..."
  "${COMPOSE[@]}" build map-worker
fi

"${COMPOSE[@]}" up -d routecraft
echo "Ожидаю локальный healthcheck..."
healthy=0
for _ in $(seq 1 40); do
  if curl --fail --silent --show-error --max-time 5 "$LOCAL_BASE_URL/api/health" >/dev/null; then
    healthy=1
    break
  fi
  sleep 3
done
if [ "$healthy" -ne 1 ]; then
  "${COMPOSE[@]}" logs --tail=100 routecraft >&2 || true
  echo "RouteCraft не прошёл локальный healthcheck." >&2
  exit 1
fi

set +e
"${COMPOSE[@]}" --profile maps run --rm map-updater --check-required >/dev/null
ready_before=$?
set -e
if [ "$ready_before" -ne 0 ] && [ "$ready_before" -ne 2 ]; then
  echo "Не удалось проверить готовность обязательных карт." >&2
  exit 1
fi

map_update_failed=0
if [ "$ready_before" -eq 2 ]; then
  echo "Обязательная карта отсутствует: запускаю первичное получение Алматы."
  if ! "${COMPOSE[@]}" --profile maps run --rm map-updater; then
    echo "Первичное получение обязательной карты завершилось ошибкой." >&2
    exit 1
  fi
elif [ "$UPDATE_MAPS" -eq 1 ]; then
  echo "Запрошено явное обновление enabled maps."
  if ! "${COMPOSE[@]}" --profile maps run --rm map-updater --update-maps; then
    map_update_failed=1
    echo "Обновление карты не удалось; ранее опубликованная карта сохранена." >&2
  fi
else
  echo "Обязательная карта уже установлена; обычный deploy её не обновляет."
fi

curl --fail --silent --show-error --max-time 10 "$LOCAL_BASE_URL/maps/manifest.json" >/dev/null
set +e
map_url="$("${COMPOSE[@]}" --profile maps run --rm map-updater --print-active-url 2>/dev/null)"
map_url_status=$?
set -e
if [ "$map_url_status" -ne 0 ] || [ -z "$map_url" ]; then
  echo "Manifest не содержит активную карту." >&2
  exit 1
fi

head_status="$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' --head --max-time 15 "$LOCAL_BASE_URL$map_url")"
range_headers="$(curl --silent --show-error --dump-header - --output /dev/null --max-time 20 -H 'Range: bytes=0-16383' "$LOCAL_BASE_URL$map_url")"
range_status="$(printf '%s\n' "$range_headers" | awk 'toupper($1) ~ /^HTTP\// { code=$2 } END { print code }')"
if [ "$head_status" != "200" ] || [ "$range_status" != "206" ]; then
  echo "Локальная проверка карты не пройдена: HEAD=$head_status Range=$range_status." >&2
  exit 1
fi
printf '%s\n' "$range_headers" | grep -qi '^accept-ranges: bytes' || { echo "Нет Accept-Ranges: bytes." >&2; exit 1; }
printf '%s\n' "$range_headers" | grep -qi '^content-range: bytes 0-16383/' || { echo "Некорректный Content-Range." >&2; exit 1; }

"${COMPOSE[@]}" up -d map-worker
trap - EXIT

public_ip_status=""
if [ -n "${ROUTECRAFT_PUBLIC_BASE_URL:-}" ]; then
  public_ip_status="$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 10 "$ROUTECRAFT_PUBLIC_BASE_URL/api/health" || true)"
fi
cloudflare_status="$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 15 https://route-craft.glladn.xyz/api/health || true)"

echo
echo "RouteCraft deployment завершён."
echo "Локальный health: OK"
echo "Карта: $map_url"
echo "HEAD: $head_status; Range: $range_status"
echo "Public IP health: ${public_ip_status:-unavailable}; Cloudflare health: ${cloudflare_status:-unavailable}"
if [ "$map_update_failed" -eq 1 ]; then
  echo "Предупреждение: обновление PMTiles не удалось, используется предыдущая рабочая версия."
fi
