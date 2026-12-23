#!/bin/sh
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$script_dir"

service=parauta
health_url=http://127.0.0.1:4173/api/health
health_attempts=6
health_delay=10

container_id=$(docker compose -f compose.yml ps -aq "$service")
if [ -z "$container_id" ]; then
  echo "Parauta is not running; install it with docker compose before scheduling updates." >&2
  exit 1
fi

previous_image=$(docker inspect --format '{{.Image}}' "$container_id")
if [ -z "$previous_image" ]; then
  echo "Could not identify the currently running image; refusing to update." >&2
  exit 1
fi

wait_for_health() {
  attempt=1
  while [ "$attempt" -le "$health_attempts" ]; do
    body=$(curl --fail --silent --show-error --max-time 10 "$health_url" 2>/dev/null || true)
    if printf '%s\n' "$body" | grep -Eq '^[[:space:]]*\{[[:space:]]*"status"[[:space:]]*:[[:space:]]*"ok"[[:space:]]*\}[[:space:]]*$'; then
      return 0
    fi
    if [ "$attempt" -lt "$health_attempts" ]; then
      sleep "$health_delay"
    fi
    attempt=$((attempt + 1))
  done
  return 1
}

echo "Pulling the latest verified Parauta image."
docker compose -f compose.yml pull "$service"

if docker compose -f compose.yml up -d --no-deps "$service" && wait_for_health; then
  echo "Parauta update is healthy."
  exit 0
fi

echo "Parauta update failed to start or pass its health check; restoring the previous image." >&2
if PARAUTA_IMAGE="$previous_image" docker compose -f compose.yml up -d --no-deps "$service" &&
  wait_for_health; then
  echo "Previous Parauta image was restored and is healthy." >&2
else
  echo "Rollback failed; inspect the Parauta container and restore it manually." >&2
fi
exit 1
