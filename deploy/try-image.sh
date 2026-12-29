#!/bin/bash
# Starts an image the way the machine does, with made-up secrets, and waits until it is healthy.
set -euo pipefail
cd "$(dirname "$0")"
. ./common.sh

[ $# -eq 1 ] || die 'Usage: try-image.sh IMAGE'
SECRET_FILES=$(mktemp -d "${TMPDIR:-/tmp}/accounts.XXXXXX")
export IMAGE=$1 FEED=try SECRET_FILES
compose() { docker compose --project-name accounts-try "$@"; }
trap 'compose down --volumes; rm -rf "$SECRET_FILES"' EXIT

for name in "${RANDOM_SECRETS[@]}" "${TYPED_SECRETS[@]}"; do
  random_secret >"$SECRET_FILES/$name"
done
# Here, the user of the container has no files of its own.
chmod -R a+rX "$SECRET_FILES"

compose up --detach --wait --wait-timeout 60 accounts || {
  compose logs accounts
  exit 1
}
compose exec -T accounts /usr/local/bin/age --version
