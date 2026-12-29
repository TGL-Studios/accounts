#!/bin/bash
set -euo pipefail

printf -v command '%q ' sudo /opt/tgl/server/as-service.sh accounts \
  /opt/tgl/accounts/compose.sh exec accounts /nodejs/bin/node dist/admin.js "$@"
# shellcheck disable=SC2029
exec ssh -t "${ACCOUNTS_HOST:-modl}" "$command"
