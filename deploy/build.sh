#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

version=${1:?Usage: build.sh VERSION}
folder=$(mktemp -d)
trap 'rm -rf "$folder"' EXIT

docker build --platform linux/arm64 --file deploy/Dockerfile --build-arg "VERSION=$version" --tag "accounts:$version" .
./deploy/try.sh "$version"

cp deploy/server/* "$folder"
echo "$version" >"$folder/version"
docker save "accounts:$version" | gzip >"$folder/image.tar.gz"
COPYFILE_DISABLE=1 tar -C "$folder" -cf "accounts-$version.tar" .
