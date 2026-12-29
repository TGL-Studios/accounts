#!/bin/bash
# Run on your own computer. Changes the real accounts, and asks before it does:
#   ./deploy/admin.sh ban Name --days 30 --reason Cheating
set -euo pipefail

printf -v command '%q ' sudo /opt/tgl/server/as-service.sh accounts \
  /opt/tgl/accounts/compose.sh exec accounts /nodejs/bin/node dist/admin.js "$@"
# shellcheck disable=SC2029
exec ssh -t "${ACCOUNTS_HOST:-modl}" "$command"
