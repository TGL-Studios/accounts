#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
. ./deploy/ask.sh
host=${ACCOUNTS_HOST:-modl}

version=${1:-$(gh release view --json tagName --jq .tagName)}
gh release view "$version" >/dev/null || die "There is no release $version."
running=$(ssh "$host" 'cat /opt/tgl/accounts/version 2>/dev/null || true')

if [ -z "$running" ]; then
  echo 'Nothing is running yet.'
else
  git fetch --quiet --tags origin
  echo "$running is running. What $version adds:"
  git --no-pager log --format='  %s' "$running..$version"
  echo 'What it takes away:'
  git --no-pager log --format='  %s' "$version..$running"
fi
ask "Deploy $version? The accounts are offline for a few seconds."

# shellcheck disable=SC2029
ssh "$host" "sudo /opt/tgl/server/deploy.sh accounts $version"
curl --silent --show-error --fail --retry 10 --retry-all-errors --retry-delay 2 --output /dev/null \
  https://account.tglstudios.com/account/health || die 'It runs, but the internet does not reach it. Look at the tunnel.'
echo "Players now use $version."
