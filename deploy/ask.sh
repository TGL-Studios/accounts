# shellcheck shell=bash

die() {
  printf '%s\n' "$*" >&2
  exit 1
}

ask() {
  local answer
  read -rp "$1 [y/N] " answer
  [[ $answer == [yY]* ]] || die 'Nothing was changed.'
}
