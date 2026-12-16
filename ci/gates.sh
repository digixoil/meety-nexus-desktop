#!/usr/bin/env bash
# Quality gates of the desktop client, the same locally and in the pipelines.
#   ci/gates.sh fast     install, format, lint, types, unit tests, build, audit
#                        (needs Node only)
#   ci/gates.sh smoke    starts the built program once and lets it check itself; needs a graphical
#                        session (on Linux without one, Xvfb is started if it is installed)
#   ci/gates.sh package  the installer of this platform and a check of the packaged program
#   ci/gates.sh install  version A installed, then B over it, both started (Windows: uninstalled)
#   ci/gates.sh deb      the same with the .deb through apt, then removed (Linux; sudo, or Docker)
#   ci/gates.sh pictures takes the pictures in doc/images again (Linux, Docker)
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

# The packaged program, as people see it, against a stand-in for Nexus.
pictures() {
  [ -d node_modules ] || npm ci --no-audit --no-fund
  npm run --silent package
  step "pictures"
  local out
  out="$(mktemp -d)"
  chmod 777 "$out" # The user of the image is another one.
  docker run --rm --init --ipc host --security-opt seccomp=unconfined -u pwuser \
    -v "$PWD:/w:ro" -v "$out:/out" -w /w mcr.microsoft.com/playwright:v1.65.2-noble \
    sh -c "Xvfb :99 -screen 0 1280x1400x24 -nolisten tcp >/dev/null 2>&1 & sleep 1; DISPLAY=:99 node scripts/pictures.mjs release/linux-unpacked/meety-nexus-desktop /out"
  mkdir -p doc/images
  cp "$out"/*.png doc/images/
  rm -rf "$out" 2>/dev/null || true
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
  # linux-unpacked, linux-arm64-unpacked, win-unpacked, win-arm64-unpacked
  local unpacked
  unpacked="$(ls -d release/*-unpacked | head -n 1)"
  if [ "$(uname -s)" = Linux ] && [ -z "${CI:-}" ]; then
    graphical_container scripts/check-package.mjs "$unpacked"
  else
    graphical scripts/check-package.mjs "$unpacked"
  fi
}

# Two installers of the format, A of this version and B one patch higher, built for this machine
# (x64 or arm64). Sets a, b, installer_a, installer_b.
installers() {
  local format="$1"
  [ -d node_modules ] || npm ci --no-audit --no-fund
  step "installers A and B ($format)"
  a="$(node -p "JSON.parse(require('fs').readFileSync('package.json', 'utf8')).version")"
  b="$(node -p "const [x, y, z] = JSON.parse(require('fs').readFileSync('package.json', 'utf8')).version.split(/[.-]/); \`\${x}.\${y}.\${Number(z) + 1}-check\`")"
  local arch targets=()
  arch="$(node -p process.arch)"
  npm run --silent build
  case "$format" in
    AppImage | deb) targets=(--linux "$format") ;;
  esac
  npx electron-builder "${targets[@]}" --publish never -c.directories.output=release-a
  npx electron-builder "${targets[@]}" --publish never -c.directories.output=release-b \
    -c.extraMetadata.version="$b"
  case "$format" in
    AppImage)
      local appimage_arch=x86_64
      [ "$arch" = arm64 ] && appimage_arch=arm64
      installer_a="release-a/meety-nexus-desktop-$a-$appimage_arch.AppImage"
      installer_b="release-b/meety-nexus-desktop-$b-$appimage_arch.AppImage"
      ;;
    deb)
      local deb_arch=amd64
      [ "$arch" = arm64 ] && deb_arch=arm64
      installer_a="release-a/meety-nexus-desktop_${a}_$deb_arch.deb"
      installer_b="release-b/meety-nexus-desktop_${b}_$deb_arch.deb"
      ;;
    nsis)
      installer_a="release-a/meety-nexus-desktop-setup-$a-$arch.exe"
      installer_b="release-b/meety-nexus-desktop-setup-$b-$arch.exe"
      ;;
  esac
}

# A installed, B over it, both started; the profile must stay. On Windows also the uninstaller.
install() {
  local a b installer_a installer_b
  case "$(uname -s)" in
    MINGW* | MSYS* | CYGWIN*) installers nsis ;;
    *) installers AppImage ;;
  esac
  step "install A, then B over it ($a, $b)"
  if [ "$(uname -s)" = Linux ] && [ -z "${CI:-}" ]; then
    graphical_container scripts/check-install.mjs "$installer_a" "$installer_b"
  else
    graphical scripts/check-install.mjs "$installer_a" "$installer_b"
  fi
}

# The .deb: A installed with apt, B over it, both started as the user, then removed. Locally in
# the Playwright image (Ubuntu), as root for apt with sudo for its user.
deb() {
  local a b installer_a installer_b
  installers deb
  step "install the .deb A, then B over it ($a, $b), then remove it"
  if [ -z "${CI:-}" ]; then
    docker run --rm --init --ipc host --security-opt seccomp=unconfined -u root \
      -v "$PWD:/w:ro" -w /w mcr.microsoft.com/playwright:v1.65.2-noble \
      sh -c "apt-get update -qq >/dev/null && apt-get install -y -qq sudo >/dev/null &&
        echo 'pwuser ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/pwuser &&
        su pwuser -c 'Xvfb :99 -screen 0 1280x1024x24 -nolisten tcp >/dev/null 2>&1 & sleep 1;
          DISPLAY=:99 node scripts/check-install.mjs $installer_a $installer_b'"
  else
    graphical scripts/check-install.mjs "$installer_a" "$installer_b"
  fi
}

case "$what" in
  fast) fast ;;
  smoke) smoke ;;
  package) package ;;
  install) install ;;
  deb) deb ;;
  pictures) pictures ;;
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
  *) echo "usage: ci/gates.sh [fast|smoke|package|install|deb|pictures]" >&2; exit 2 ;;
esac
printf '\n==== gates passed (%s)\n' "$what"
