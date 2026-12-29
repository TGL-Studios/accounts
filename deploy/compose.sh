#!/bin/bash
# Docker Compose for the running version: compose.sh ps, compose.sh logs --follow accounts
set -euo pipefail
cd "$(dirname "$0")"
. ./common.sh

IMAGE=${IMAGE:-$(cat "$STATE/image")}
FEED=$(cat "$STATE/feed")
export IMAGE FEED SECRET_FILES
exec docker compose "$@"
