#!/usr/bin/env bash
# Quality gates of the desktop client, the same locally and in the pipelines.
#   ci/gates.sh fast     install, format, lint, types, unit tests, build, audit
#                        (needs Node only)
#   ci/gates.sh smoke    starts the built program once and lets it check itself; needs a graphical
#                        session (on Linux without one, Xvfb is started if it is installed)
#   ci/gates.sh package  the installer of this platform and a check of the packaged program
#   ci/gates.sh install  version A installed, then B over it, both started (Windows: uninstalled)
#   ci/gates.sh          fast and smoke; the smoke on Linux in the Playwright image through Docker
set -euo pipefail
cd "$(dirname "$0")/.."
what="${1:-all}"

step() { printf '\n==== %s\n' "$1"; }

fast() {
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

# Runs a Node script that starts Electron: with Xvfb on Linux without a display.
graphical() {
  local display_pid=""
  if [ "$(uname -s)" = Linux ] && [ -z "${DISPLAY:-}" ] && command -v Xvfb >/dev/null; then
    Xvfb :99 -screen 0 1280x1024x24 -nolisten tcp >/dev/null 2>&1 &
    display_pid=$!
    export DISPLAY=:99
    sleep 1
  fi
  local result=0
  node "$@" || result=$?
  [ -z "$display_pid" ] || kill "$display_pid" 2>/dev/null || true
  return "$result"
}

# Locally on Linux: in the Playwright image, which has the libraries Electron needs.
graphical_container() {
  docker run --rm --init --ipc host --security-opt seccomp=unconfined -u pwuser \
    -v "$PWD:/w:ro" -w /w mcr.microsoft.com/playwright:v1.65.2-noble \
    sh -c "Xvfb :99 -screen 0 1280x1024x24 -nolisten tcp >/dev/null 2>&1 & sleep 1; DISPLAY=:99 node $*"
}

smoke() {
  [ -d node_modules ] || npm ci --no-audit --no-fund
  [ -f build/main/index.js ] || npm run --silent build
  step "Electron (checked against the sums in the package)"
  npx --no-install install-electron
  step "smoke"
  graphical scripts/smoke.mjs
}

# The installer of this platform (Linux: AppImage, Windows: NSIS), then a check of what it holds.
package() {
  [ -d node_modules ] || npm ci --no-audit --no-fund
  step "package"
  npm run --silent package
  step "package check"
  local unpacked=release/linux-unpacked
  case "$(uname -s)" in MINGW* | MSYS* | CYGWIN*) unpacked=release/win-unpacked ;; esac
  if [ "$(uname -s)" = Linux ] && [ -z "${CI:-}" ]; then
    graphical_container scripts/check-package.mjs "$unpacked"
  else
    graphical scripts/check-package.mjs "$unpacked"
  fi
}

# Two installers, A of this version and B one patch higher, then A installed, B over it, both
# started; the profile must stay. On Windows also the uninstaller.
install() {
  [ -d node_modules ] || npm ci --no-audit --no-fund
  step "installers A and B"
  local a b
  a="$(node -p "JSON.parse(require('fs').readFileSync('package.json', 'utf8')).version")"
  b="$(node -p "const [x, y, z] = JSON.parse(require('fs').readFileSync('package.json', 'utf8')).version.split(/[.-]/); \`\${x}.\${y}.\${Number(z) + 1}-check\`")"
  npm run --silent build
  npx electron-builder --publish never -c.directories.output=release-a
  npx electron-builder --publish never -c.directories.output=release-b -c.extraMetadata.version="$b"
  local installer_a=release-a/meety-nexus-desktop-$a-x86_64.AppImage
  local installer_b=release-b/meety-nexus-desktop-$b-x86_64.AppImage
  case "$(uname -s)" in
    MINGW* | MSYS* | CYGWIN*)
      installer_a=release-a/meety-nexus-desktop-setup-$a-x64.exe
      installer_b=release-b/meety-nexus-desktop-setup-$b-x64.exe
      ;;
  esac
  step "install A, then B over it ($a, $b)"
  if [ "$(uname -s)" = Linux ] && [ -z "${CI:-}" ]; then
    graphical_container scripts/check-install.mjs "$installer_a" "$installer_b"
  else
    graphical scripts/check-install.mjs "$installer_a" "$installer_b"
  fi
}

case "$what" in
  fast) fast ;;
  smoke) smoke ;;
  package) package ;;
  install) install ;;
  all)
    fast
    if [ "$(uname -s)" = Linux ]; then
      npx --no-install install-electron
      step "smoke in the Playwright image"
      graphical_container scripts/smoke.mjs
    else
      smoke
    fi
    ;;
  *) echo "usage: ci/gates.sh [fast|smoke|package|install]" >&2; exit 2 ;;
esac
printf '\n==== gates passed (%s)\n' "$what"
