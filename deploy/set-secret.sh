#!/bin/bash
# Asks for a secret without showing it: set-secret.sh google-secret
# Makes a new random one instead: set-secret.sh cookie-key --random
set -euo pipefail
cd "$(dirname "$0")"
. ./common.sh

name=${1-}
[[ " ${RANDOM_SECRETS[*]} ${TYPED_SECRETS[*]} " == *" $name "* && -n $name ]] ||
  die "Choose one of: ${RANDOM_SECRETS[*]} ${TYPED_SECRETS[*]}"

if [ "${2-}" = --random ]; then
  [[ " ${RANDOM_SECRETS[*]} " == *" $name "* ]] || die "$name can't be random."
  value=$(random_secret)
else
  [ -t 0 ] || die 'This has to be typed in.'
  prompt="$name: "
  if [[ $name == client-* ]]; then prompt="The game's secret, of which only the hash is kept: "; fi
  read -rsp "$prompt" value && echo
  [[ $value =~ ^[^[:space:],]+$ ]] || die 'It is empty, or has a space or a comma in it. Nothing was changed.'
fi
if [[ $name == client-* ]]; then
  value=$(printf %s "$value" | openssl dgst -sha256 -binary | openssl base64 | tr '+/' '-_' | tr -d '=')
fi

if [[ $name =~ ^(client-.*|cookie-key|bar-key)$ && -e $SECRET_FILES/$name ]]; then
  read -rp 'Should the old one keep working until you run this again? [y/N] ' keep
  if [[ $keep == [yY]* ]]; then
    old=$(read_secret "$name")
    value=$value,${old%%,*}
  fi
fi
printf %s "$value" | store_secret "$name"
echo "$name is set."

# A container keeps the file it started with.
if [ -f "$STATE/image" ]; then
  if [ "$name" = tunnel-token ]; then ./compose.sh restart cloudflared; else ./compose.sh restart accounts; fi
fi
