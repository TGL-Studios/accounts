#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
. ./common.sh

mkdir -p "$STATE" "$SECRET_FILES"
chmod 700 "$STATE" "$SECRET_FILES"
[ -f "$STATE/feed" ] || echo production-1 >"$STATE/feed"

for name in "${RANDOM_SECRETS[@]}"; do
  [ -e "$SECRET_FILES/$name" ] || random_secret | store_secret "$name"
done

echo 'Now set these with set-secret.sh:'
for name in "${TYPED_SECRETS[@]}"; do
  [ -e "$SECRET_FILES/$name" ] || echo "  $name"
done
