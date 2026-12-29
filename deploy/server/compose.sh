#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
. ./common.sh

VERSION=$(cat version)
FEED=$(cat "$STATE/feed")
export VERSION FEED SECRET_FILES
exec docker compose "$@"
