#!/bin/bash
# Moves to the image that GitHub approved, and goes back to the one before if it doesn't get healthy.
# With --retry, it also takes one that failed before.
set -euo pipefail
cd "$(dirname "$0")"
. ./common.sh
LIVE=${LIVE:-ghcr.io/tgl-studios/accounts:live}

tell() {
  echo "$1"
  # The address comes from stdin, because every user of the machine can see the arguments of a program.
  printf 'url = "%s"\n' "$(read_secret alert-webhook)" |
    curl --config - --silent --show-error --fail --max-time 10 --output /dev/null \
      --header 'content-type: application/json' --data "{\"content\": \"$1\"}" || true
}

for name in "${RANDOM_SECRETS[@]}" "${TYPED_SECRETS[@]}"; do
  [ -e "$SECRET_FILES/$name" ] || die "The secret $name is missing."
done
lock --nonblock || exit 0

docker pull --quiet "$LIVE" >/dev/null
new=$(docker image inspect --format '{{index .RepoDigests 0}}' "$LIVE")
old=$(cat "$STATE/image" 2>/dev/null || true)
failed=$(cat "$STATE/failed" 2>/dev/null || true)
[ "$new" != "$old" ] || exit 0
[ "$new" != "$failed" ] || [ "${1-}" = --retry ] || exit 0

commit=$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$new")
version="Version ${commit:0:7} of the accounts"
echo "$version is starting."
if IMAGE=$new start_accounts; then
  echo "$new" >"$STATE/image"
  rm -f "$STATE/failed"
  docker image prune --all --force >/dev/null
  echo "$version is running."
  exit 0
fi

echo "$new" >"$STATE/failed"
IMAGE=$new ./compose.sh logs --tail 50 accounts || true
if [ -z "$old" ]; then
  IMAGE=$new ./compose.sh down
  tell "$version doesn't start, and there is none before it."
elif start_accounts; then
  tell "$version doesn't start. The one before it runs again."
else
  tell "$version doesn't start, and the one before it doesn't either. The accounts are down."
fi
exit 1
