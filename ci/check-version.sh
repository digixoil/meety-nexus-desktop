#!/usr/bin/env bash
# A release tag must name the version of package.json, and the changelog must have its section.
# Usage: ci/check-version.sh v1.2.3
set -euo pipefail
cd "$(dirname "$0")/.."
tag="${1:?usage: ci/check-version.sh vX.Y.Z}"
version="$(node -p "JSON.parse(require('fs').readFileSync('package.json', 'utf8')).version")"
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] || { echo "FAIL  $tag is no version tag"; exit 1; }
[ "$tag" = "v$version" ] || { echo "FAIL  tag $tag, package.json $version"; exit 1; }
ci/release-notes.sh "$version" >/dev/null || { echo "FAIL  CHANGELOG.md has no section [$version]"; exit 1; }
echo "ok    $tag is the version of package.json and has its changelog section"
