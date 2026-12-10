#!/usr/bin/env bash
set -euo pipefail

# Signs the Firefox extension unlisted on AMO and opens the signed XPI in
# Firefox, whose install prompt adds it to the running profile with host
# permissions granted immediately. Never copy the XPI directly into the
# profile's extensions/ directory: Firefox grants a Manifest V3 add-on its
# host permissions automatically only on ADDON_INSTALL, not sideloaded
# ADDON_ENABLE.
# AMO rejects version reuse: bump manifest.json (and package.json) first.

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
credentials="$project_root/amo-credentials.local"
installer="$project_root/dist/google-flights-hide-emissions.xpi"
firefox_bin="${FIREFOX_BIN:-$HOME/.local/opt/firefox/firefox}"
open_in_firefox=1
if [[ "${1:-}" == "--no-open" ]]; then
  open_in_firefox=0
fi

if [[ ! -f "$credentials" ]]; then
  echo "AMO credentials not found at $credentials" >&2
  echo "Create or symlink ./amo-credentials.local with AMO_JWT_ISSUER and AMO_JWT_SECRET (see README.md)." >&2
  exit 1
fi

cd "$project_root"
npm run lint

artifacts="$(mktemp -d)"
trap 'rm -rf "$artifacts"' EXIT

set -a
# shellcheck source=/dev/null
source "$credentials"
set +a

WEB_EXT_API_KEY="$AMO_JWT_ISSUER" WEB_EXT_API_SECRET="$AMO_JWT_SECRET" \
  npx web-ext sign --channel=unlisted \
    --source-dir . \
    --artifacts-dir "$artifacts" \
    --ignore-files README.md AGENTS.md package.json package-lock.json \
      amo-metadata.json amo-credentials.local \
      build-and-submit-listed.ps1 build-chrome-package.ps1 \
      scripts 'scripts/**' dist 'dist/**' node_modules 'node_modules/**'

version="$(node -p 'require("./manifest.json").version')"
signed_xpi="$(ls -t "$artifacts"/*-"$version".xpi | head -n 1)"
mkdir -p "$(dirname "$installer")"
cp "$signed_xpi" "$installer"

echo "Signed $version -> $installer"
if [[ "$open_in_firefox" -eq 1 ]]; then
  # Detached so launching Firefox does not block this script.
  setsid -f "$firefox_bin" "$installer" >/dev/null 2>&1
  echo "Firefox opened the install prompt: press Add to activate it in the running profile."
fi
