#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/server"
# shellcheck source=server/common.sh
. ./common.sh

mkdir -p ../../.local
SECRET_FILES=$(mktemp -d "$(cd ../../.local && pwd)/secrets.XXXXXX")
export VERSION=${1:?Usage: try.sh VERSION} FEED=try SECRET_FILES
compose() { docker compose --project-name accounts-try "$@"; }
trap 'compose down --volumes; rm -rf "$SECRET_FILES"' EXIT

for name in "${RANDOM_SECRETS[@]}" "${TYPED_SECRETS[@]}"; do
  random_secret >"$SECRET_FILES/$name"
done
chmod -R a+rX "$SECRET_FILES"

compose up --detach --wait --wait-timeout 60 accounts || {
  compose logs accounts
  exit 1
}
compose exec -T accounts /usr/local/bin/age --version
