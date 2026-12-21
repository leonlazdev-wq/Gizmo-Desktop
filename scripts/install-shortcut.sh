#!/usr/bin/env bash
# Creates a Linux Desktop shortcut, Application Menu launcher, hicolor icons, and gizmo:// handler.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LAUNCHER="$APP_DIR/scripts/launch.sh"
ICON="$APP_DIR/assets/icon.png"
chmod +x "$LAUNCHER"

APPS_DIR="$HOME/.local/share/applications"
ICONS_BASE="$HOME/.local/share/icons/hicolor"
DESKTOP_DIR="${XDG_DESKTOP_DIR:-$HOME/Desktop}"
mkdir -p "$APPS_DIR"

# Install themed icon copies for crisp dock/menu caching
if [[ -f "$APP_DIR/assets/icon.png" ]]; then
  mkdir -p "$ICONS_BASE/512x512/apps"
  cp -f "$APP_DIR/assets/icon.png" "$ICONS_BASE/512x512/apps/gizmo-desktop.png"
fi
if [[ -f "$APP_DIR/assets/icon-256.png" ]]; then
  mkdir -p "$ICONS_BASE/256x256/apps"
  cp -f "$APP_DIR/assets/icon-256.png" "$ICONS_BASE/256x256/apps/gizmo-desktop.png"
fi
if [[ -f "$APP_DIR/assets/icon-64.png" ]]; then
  mkdir -p "$ICONS_BASE/64x64/apps"
  cp -f "$APP_DIR/assets/icon-64.png" "$ICONS_BASE/64x64/apps/gizmo-desktop.png"
fi
if [[ -f "$APP_DIR/assets/icon.svg" ]]; then
  mkdir -p "$ICONS_BASE/scalable/apps"
  cp -f "$APP_DIR/assets/icon.svg" "$ICONS_BASE/scalable/apps/gizmo-desktop.svg"
fi

DESKTOP_CONTENT="[Desktop Entry]
Version=1.0
Type=Application
Name=Gizmo Desktop
GenericName=AI Coding & Desktop Studio
Comment=Code Mode, Work Mode, Agent Mode, and Hey Gizmo Skydive desktop control
Exec=\"$LAUNCHER\" %u
Icon=$ICON
Terminal=false
Categories=Development;Utility;
MimeType=x-scheme-handler/gizmo;
StartupWMClass=gizmo-desktop
"

APP_FILE="$APPS_DIR/gizmo-desktop.desktop"
printf '%s' "$DESKTOP_CONTENT" > "$APP_FILE"
chmod +x "$APP_FILE"

if [[ -d "$DESKTOP_DIR" ]]; then
  DESK_FILE="$DESKTOP_DIR/Gizmo Desktop.desktop"
  printf '%s' "$DESKTOP_CONTENT" > "$DESK_FILE"
  chmod +x "$DESK_FILE"
  # Mark trusted on GNOME so double-clicking launches immediately
  if command -v gio >/dev/null 2>&1; then
    gio set "$DESK_FILE" metadata::trusted true 2>/dev/null || true
  fi
  echo "Created Desktop shortcut: $DESK_FILE"
fi

if command -v gtk-update-icon-cache >/dev/null 2>&1 && [[ -d "$ICONS_BASE" ]]; then
  gtk-update-icon-cache -f -t "$ICONS_BASE" 2>/dev/null || true
fi

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APPS_DIR" 2>/dev/null || true
fi

if command -v xdg-mime >/dev/null 2>&1; then
  xdg-mime default gizmo-desktop.desktop x-scheme-handler/gizmo 2>/dev/null || true
  echo "Registered gizmo:// protocol handler"
fi

echo "Installed App Menu launcher: $APP_FILE"
echo "Using icon: $ICON"
