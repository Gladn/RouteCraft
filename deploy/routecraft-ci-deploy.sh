#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

project_dir=/opt/routecraft
state_dir=/var/lib/routecraft-deploy
registry=ghcr.io/gladn/routecraft
compose=(
  docker compose --project-name routecraft --project-directory "$project_dir"
  --env-file "$project_dir/.env"
  -f /etc/routecraft/compose.yml -f /etc/routecraft/compose.release.yml
)

command=${SSH_ORIGINAL_COMMAND:-}
if [[ "$command" == check ]]; then
  docker compose version --short
  ROUTECRAFT_APP_IMAGE=routecraft:preflight ROUTECRAFT_WORKER_IMAGE=routecraft-worker:preflight \
    "${compose[@]}" --profile maps config --quiet
  exit
fi
if [[ ! "$command" =~ ^deploy\ ([0-9a-f]{40})\ (sha256:[0-9a-f]{64})\ (sha256:[0-9a-f]{64})$ ]]; then
  echo 'Expected: deploy COMMIT APP_DIGEST WORKER_DIGEST' >&2
  exit 2
fi
revision=${BASH_REMATCH[1]}
app_image="$registry@${BASH_REMATCH[2]}"
worker_image="$registry-worker@${BASH_REMATCH[3]}"

exec 9>"$state_dir/deploy.lock"
flock -n 9 || { echo 'A RouteCraft deployment is already running.' >&2; exit 1; }
docker_config=$(mktemp -d)
switch_started=0

wait_for_app() {
  for _ in {1..30}; do
    if curl --fail --silent --max-time 3 http://127.0.0.1/api/health >/dev/null; then
      return 0
    fi
    sleep 2
  done
  return 1
}

cleanup() {
  local status=$?
  trap - EXIT
  rm -f -- "$docker_config/config.json"
  rmdir -- "$docker_config" || true
  if (( status != 0 && switch_started == 1 )); then
    echo "Release $revision failed. Restoring the previous containers." >&2
    export ROUTECRAFT_APP_IMAGE=routecraft-rollback:app
    export ROUTECRAFT_WORKER_IMAGE=routecraft-rollback:worker
    if "${compose[@]}" up -d --no-deps --no-build --pull never routecraft \
      && "${compose[@]}" up -d --no-deps --no-build --pull never map-worker \
      && wait_for_app; then
      echo 'Previous application restored and responding.' >&2
    else
      echo 'The rollback requires attention on the server.' >&2
    fi
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

IFS= read -r -t 20 token
printf '%s' "$token" | timeout 30 docker --config "$docker_config" login ghcr.io \
  --username Gladn --password-stdin >/dev/null
unset token

for image in "$app_image" "$worker_image"; do
  timeout 240 docker --config "$docker_config" pull "$image"
  if [[ "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")" != "$revision" ]]; then
    echo "Image revision does not match $revision." >&2
    exit 1
  fi
done

docker tag "$(docker inspect --format '{{.Image}}' routecraft)" routecraft-rollback:app
docker tag "$(docker inspect --format '{{.Image}}' routecraft-map-worker)" routecraft-rollback:worker

export ROUTECRAFT_APP_IMAGE="$app_image"
export ROUTECRAFT_WORKER_IMAGE="$worker_image"
"${compose[@]}" --profile maps config --quiet

switch_started=1
"${compose[@]}" stop --timeout 10 map-worker
"${compose[@]}" up -d --no-deps --no-build --pull never routecraft
wait_for_app || { echo 'RouteCraft /api/health did not return success.' >&2; exit 1; }
"${compose[@]}" up -d --no-deps --no-build --pull never map-worker
for _ in {1..5}; do
  sleep 2
  if [[ "$(docker inspect --format '{{.State.Status}}:{{.RestartCount}}' routecraft-map-worker)" != running:0 ]]; then
    echo 'RouteCraft map worker did not stay running.' >&2
    exit 1
  fi
done

printf '%s\n' "$revision" > "$state_dir/revision"
printf 'Deployed %s. RouteCraft is responding and the map worker is running.\n' "$revision"
