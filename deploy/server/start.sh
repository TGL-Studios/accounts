#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
. ./common.sh

for name in "${RANDOM_SECRETS[@]}" "${TYPED_SECRETS[@]}"; do
  [ -e "$SECRET_FILES/$name" ] || die "The secret $name is missing. Set it with set-secret.sh."
done
lock --timeout 300

if [ -f image.tar.gz ]; then docker load --quiet --input image.tar.gz; fi
start_accounts || {
  ./compose.sh logs --tail 50 accounts
  ./compose.sh rm --stop --force accounts
  exit 1
}
docker image prune --all --force >/dev/null
