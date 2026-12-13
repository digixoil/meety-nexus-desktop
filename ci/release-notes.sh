#!/usr/bin/env bash
# Prints the section of CHANGELOG.md for a version, without its heading ("## [1.2.3] - date").
# Usage: ci/release-notes.sh 1.2.3
set -euo pipefail
cd "$(dirname "$0")/.."
version="${1:?usage: ci/release-notes.sh X.Y.Z}"
notes="$(awk -v v="$version" '
  /^## / { if (found) exit; if (index($0, "## [" v "]") == 1) { found = 1; next } }
  found { print }
' CHANGELOG.md)"
[ -n "$(printf '%s' "$notes" | tr -d '[:space:]')" ] || exit 1
printf '%s\n' "$notes" | sed -e '/./,$!d'
