#!/usr/bin/env bash
# Build the web image off-cluster for a release commit and save it as a tar for
# `./install.sh --upgrade --image FILE` (docs/operations/upgrade.md).
# Usage: deploy/build-web-image.sh <commit> <web_uid> <web_gid> <out.tar>
set -euo pipefail

if [ "$#" -ne 4 ]; then
    echo "usage: $0 <commit> <web_uid> <web_gid> <out.tar>" >&2
    exit 2
fi
commit=$(git rev-parse --verify "$1^{commit}")
uid=$2
gid=$3
out=$4

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

git archive "$commit" | tar -x -C "$tmp"
(
    cd "$tmp"
    docker build -f deploy/web.Dockerfile \
        --build-arg "SD_WEB_UID=$uid" --build-arg "SD_WEB_GID=$gid" \
        --label "org.slurmdeck.commit=$commit" \
        -t slurm-deck-web:local .
)
docker save -o "$out" slurm-deck-web:local
echo "commit $commit"
if command -v sha256sum >/dev/null; then sha256sum "$out"; else shasum -a 256 "$out"; fi
