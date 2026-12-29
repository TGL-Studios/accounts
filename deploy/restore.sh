#!/bin/bash
# Puts a database from stdin in the place of the running one, and keeps the old one next to it.
# The script restore.sh in accounts-backup prints the command for this.
set -euo pipefail
cd "$(dirname "$0")"
. ./common.sh

[[ ${1-} =~ ^[0-9a-f]{64}$ ]] || die 'Usage: restore.sh SHA-256 <accounts.sqlite'
incoming=$HOME/restore.sqlite
trap 'rm -f "$incoming"' EXIT
cat >"$incoming"
echo "$1  $incoming" | sha256sum --check --quiet || die 'The file came through damaged. Nothing was changed.'

old=before-$(date -u +%Y%m%dT%H%M%SZ)
lock --timeout 300
./compose.sh stop accounts
# shellcheck disable=SC2016
as_containers '
  cd "$1"
  mkdir "$2"
  for file in accounts.sqlite accounts.sqlite-wal accounts.sqlite-shm; do
    if [ -e "$file" ]; then mv "$file" "$2"; fi
  done
  install -o 65532 -g 65532 -m 600 "$3" accounts.sqlite
' sh "$(docker volume inspect --format '{{.Mountpoint}}' accounts_data)" "$old" "$incoming"

# The list of changes starts over, and only a new name for it tells the games so.
echo "production-$(date -u +%Y%m%dT%H%M%SZ)" >"$STATE/feed"
start_accounts
echo "The accounts run on the restored database, with a new FEED. The old one is in $old of the data volume."
