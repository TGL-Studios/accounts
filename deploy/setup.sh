#!/bin/bash
# Makes the keys, and starts to look for new versions. It can run again without harm.
set -euo pipefail
cd "$(dirname "$0")"
. ./common.sh

mkdir -p "$STATE" "$SECRET_FILES"
chmod 700 "$STATE" "$SECRET_FILES"
[ -f "$STATE/feed" ] || echo production-1 >"$STATE/feed"

for name in "${RANDOM_SECRETS[@]}"; do
  [ -e "$SECRET_FILES/$name" ] || random_secret | store_secret "$name"
done

systemctl --user link "$PWD/accounts-deploy.service"
systemctl --user enable --now "$PWD/accounts-deploy.timer"

echo 'Now set these with set-secret.sh. The service starts within a minute after the last one:'
for name in "${TYPED_SECRETS[@]}"; do
  [ -e "$SECRET_FILES/$name" ] || echo "  $name"
done
