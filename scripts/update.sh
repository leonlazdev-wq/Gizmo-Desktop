#!/usr/bin/env bash
# One-command updater for Gizmo Desktop.
# Usage: bash scripts/update.sh [--launch]
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

LAUNCH=false
for arg in "$@"; do
  case "$arg" in
    --launch)
      LAUNCH=true
      ;;
  esac
done

echo "==> Updating Gizmo Desktop in $APP_DIR"
git pull --ff-only origin main

echo "==> Installing dependencies"
npm install

echo "==> Ensuring Electron runtime"
node scripts/ensure-electron.js

echo "==> Building renderer"
npm run build:renderer

echo "==> Refreshing desktop shortcut & icon"
bash scripts/install-shortcut.sh

echo "==> Gizmo Desktop is up to date."
if [[ "$LAUNCH" == "true" ]]; then
  echo "==> Launching Gizmo Desktop detached..."
  bash scripts/launch.sh
else
  echo "Launch anytime with: bash scripts/launch.sh (or click the Gizmo Desktop shortcut)"
fi
