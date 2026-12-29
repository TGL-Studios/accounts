#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
. ./deploy/ask.sh

[[ ${1-} =~ ^(major|minor|patch)$ ]] || die 'Usage: release.sh major|minor|patch'
git fetch --quiet --tags origin
[ -z "$(git status --porcelain)" ] || die 'Commit your changes first.'
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || die 'Only what is on main in GitHub can be released.'

last=$(git tag --list 'v*' --sort=-version:refname | head -1)
if [ -z "$last" ]; then
  version=v1.0.0
else
  [ "$(git rev-parse "$last^{commit}")" != "$(git rev-parse HEAD)" ] || die "This is $last already. Run deploy.sh to deploy it."
  IFS=. read -r major minor patch <<<"${last#v}"
  case $1 in
    major) version=v$((major + 1)).0.0 ;;
    minor) version=v$major.$((minor + 1)).0 ;;
    patch) version=v$major.$minor.$((patch + 1)) ;;
  esac
  echo "Since $last:"
  git --no-pager log --format='  %s' "$last..HEAD"
fi
ask "Release $version?"

git push --quiet origin "HEAD:refs/tags/$version"
echo 'GitHub now runs the tests and builds it.'
run=''
while [ -z "$run" ]; do
  sleep 3
  run=$(gh run list --workflow release.yml --branch "$version" --json databaseId --jq '.[0].databaseId // empty')
done
gh run watch "$run" --exit-status --compact --interval 10 ||
  die "$version isn't released, because something failed. Fix it, and release the next number."
exec ./deploy/deploy.sh "$version"
