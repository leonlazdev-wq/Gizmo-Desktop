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
    --help|-h)
      echo "Usage: bash scripts/update.sh [--launch]"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      echo "Usage: bash scripts/update.sh [--launch]" >&2
      exit 2
      ;;
  esac
done

for command in git node npm; do
  if ! command -v "$command" >/dev/null 2>&1; then
    echo "Missing required command: $command" >&2
    exit 1
  fi
done

if [[ "$(node -p '(() => { const [major, minor, patch] = process.versions.node.split(".").map(Number); return major > 22 || (major === 22 && (minor > 22 || (minor === 22 && patch >= 2))); })()')" != true ]]; then
  echo "Gizmo Desktop requires Node.js 22.22.2 or newer." >&2
  exit 1
fi

if [[ "$(git branch --show-current)" != main ]]; then
  echo "Update stopped. Check out the main branch before running this updater." >&2
  exit 1
fi

echo "==> Updating Gizmo Desktop in $APP_DIR"
if ! git pull --ff-only origin main; then
  echo "Update stopped. Your local changes were preserved. Resolve any Git conflicts and retry." >&2
  exit 1
fi

echo "==> Installing dependencies from the lockfile"
npm ci --no-audit --no-fund

echo "==> Ensuring Electron runtime"
node scripts/ensure-electron.js

echo "==> Running Desktop tests"
npm test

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
