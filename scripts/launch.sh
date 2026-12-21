#!/usr/bin/env bash
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

# Build renderer once if dist/ is missing
if [[ ! -f "$APP_DIR/dist/index.html" ]]; then
  npm run build:renderer
fi

ELECTRON_BIN="$APP_DIR/node_modules/.bin/electron"
if [[ ! -x "$ELECTRON_BIN" ]]; then
  exec npx electron "$APP_DIR" "$@"
fi
exec "$ELECTRON_BIN" "$APP_DIR" "$@"
