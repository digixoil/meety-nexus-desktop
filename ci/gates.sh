#!/usr/bin/env bash
# Quality gates of the desktop client, the same locally and in the pipelines.
#   ci/gates.sh fast     vendored packages, install, format, lint, types, unit tests, build, audit
#                        (needs Node only)
#   ci/gates.sh smoke    starts the built program once and lets it check itself; needs a graphical
#                        session (on Linux without one, Xvfb is started if it is installed)
#   ci/gates.sh          both; the smoke on Linux in the Playwright image through Docker
set -euo pipefail
cd "$(dirname "$0")/.."
what="${1:-all}"

step() { printf '\n==== %s\n' "$1"; }

fast() {
  step "vendored packages"
  (cd vendor && sha256sum -c SHA256SUMS)
  step "install"
  npm ci --no-audit --no-fund
  step "format, lint, types"
  npm run --silent format:check
  npm run --silent lint
  npm run --silent typecheck
  step "unit tests"
  npm test --silent
  step "build"
  npm run --silent build
  step "audit (dependencies that ship)"
  npm audit --omit=dev --audit-level=high
}

smoke() {
  [ -d node_modules ] || npm ci --no-audit --no-fund
  [ -f build/main/index.js ] || npm run --silent build
  step "Electron (checked against the sums in the package)"
  npx --no-install install-electron
  step "smoke"
  local display_pid=""
  if [ "$(uname -s)" = Linux ] && [ -z "${DISPLAY:-}" ] && command -v Xvfb >/dev/null; then
    Xvfb :99 -screen 0 1280x1024x24 -nolisten tcp >/dev/null 2>&1 &
    display_pid=$!
    export DISPLAY=:99
    sleep 1
  fi
  local result=0
  node scripts/smoke.mjs || result=$?
  [ -z "$display_pid" ] || kill "$display_pid" 2>/dev/null || true
  return "$result"
}

# Locally: the Linux smoke runs in the Playwright image, which has the libraries Electron needs.
smoke_container() {
  step "smoke in the Playwright image"
  docker run --rm --init --ipc host --security-opt seccomp=unconfined -u pwuser \
    -v "$PWD:/w:ro" -w /w mcr.microsoft.com/playwright:v1.65.2-noble \
    sh -c 'Xvfb :99 -screen 0 1280x1024x24 -nolisten tcp >/dev/null 2>&1 & sleep 1; DISPLAY=:99 node scripts/smoke.mjs'
}

case "$what" in
  fast) fast ;;
  smoke) smoke ;;
  all)
    fast
    if [ "$(uname -s)" = Linux ]; then
      npx --no-install install-electron
      smoke_container
    else
      smoke
    fi
    ;;
  *) echo "usage: ci/gates.sh [fast|smoke]" >&2; exit 2 ;;
esac
printf '\n==== gates passed (%s)\n' "$what"
