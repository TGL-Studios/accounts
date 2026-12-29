# shellcheck shell=bash disable=SC2034
# Shared by the scripts that run on the machine as the service's user.

STATE=$HOME/state
SECRET_FILES=$HOME/secrets
RANDOM_SECRETS=(cookie-key bar-key backup-token)
TYPED_SECRETS=(google-secret discord-secret turnstile-secret alert-webhook
  client-cities client-cities-beta tunnel-token)

die() {
  printf '%s\n' "$*" >&2
  exit 1
}

# Only one of the scripts that start and stop the service may run at a time.
lock() { exec 9>"$STATE/lock" && flock "$@" 9; }

# The files belong to user 65532 of the containers, whom only a user namespace can stand in for.
as_containers() { rootlesskit sh -euc "$@"; }

# shellcheck disable=SC2016
store_secret() {
  as_containers 'umask 377; cat >"$1.new"; chown 65532:65532 "$1.new"; mv "$1.new" "$1"' sh "$SECRET_FILES/$1"
}

read_secret() { rootlesskit cat "$SECRET_FILES/$1"; }

random_secret() { openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n'; }

start_accounts() {
  ./compose.sh up --detach --wait --wait-timeout 120 accounts &&
    ./compose.sh up --detach cloudflared
}
