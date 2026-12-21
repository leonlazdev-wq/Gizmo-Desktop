# Gizmo Desktop

**Gizmo Desktop** is an open-source, cross-platform AI studio for **Linux** and **Windows** — combining an Antigravity/Codex-style coding & work environment with **Agent Mode** browser automation and **"Hey Gizmo" Skydive** real-time desktop control.

## Highlights

- **Code Mode** — Open any local repository, browse files, inspect live Git diffs, run terminal commands, and let Gizmo read, edit, and test your codebase directly.
- **Work Mode** — Distraction-free writing, research, scratchpad canvas, markdown export, and full Gizmo Server web tools.
- **Agent Mode** — Built-in autonomous browser control connected to your Gizmo Server, with **Fast Mode (instant)** and **Human Mode (paced)** typing toggles.
- **Gizmo Skydive (`"Hey Gizmo"`)** — Real-time visual desktop control powered by [Opensky](https://github.com/saadkamal/opensky)'s MIT-licensed Linux (GNOME Wayland / X11 / Hyprland) and Windows native input engine:
  - Say **"Hey Gizmo"** or press `Ctrl+Shift+G` from anywhere.
  - **Act**, **Guide** (visual pointer & highlights only), and **Dry Run** modes.
  - Transparent click-through on-screen pointer, click ripples, target boxes, and live captions.
  - Safety approval gates before destructive / send / purchase / submit actions + `Esc` emergency stop.
- **Models & Effort** — Connect to your **Gizmo Server** (home GPU + cloud providers), local **Ollama**, **llama.cpp (`llama-server`)**, **LM Studio**, or direct API keys. Switch reasoning **Effort** (`Low` / `Med` / `High` / `Max`) right in the composer.
- **Skills Studio & Custom Skills** — Toggle built-in skills or create custom `SKILL.md` skills stored in `~/.gizmo-desktop/skills/`.
- **`gizmo://` Deep Links** — Launch directly from the Gizmo web app into a repo or server (`gizmo://open?server=...&repo=...`).

## Quick Start (Linux & Windows)

### Prerequisites
- **Node.js 20+**
- On **Linux X11**: `xdotool` (for desktop clicks/typing in Skydive)
- On **Linux GNOME Wayland**: Python 3 + XDG Desktop Portal (built into GNOME; grant Screen Sharing when prompted)
- On **Windows**: Native Win32 input via `koffi` works out of the box

### Run from source
```bash
git clone https://github.com/leonlazdev-wq/Gizmo-Desktop.git
cd Gizmo-Desktop
npm ci
npm start
```

### Fedora

Install Node.js 20 or newer, Git and Python, then install the desktop app.

```bash
sudo dnf install -y git nodejs python3
node --version
cd "$HOME"
git clone https://github.com/leonlazdev-wq/Gizmo-Desktop.git
cd Gizmo-Desktop
npm ci
npm run install:shortcut
npm start
```

The app launches in the background. Sign in to your Gizmo Server from Settings to use its models.
On Wayland, allow the desktop sharing prompt when using Skydive.
If the app fails to start, check `~/.local/state/gizmo-desktop/launch.log` or run
`npm run start:fg` to see startup output in the terminal.

### Update and launch on Linux

Close Gizmo Desktop first, then run the updater from your cloned directory.

```bash
cd "$HOME/Gizmo-Desktop" && bash scripts/update.sh --launch
```

The updater fast-forwards `main`, installs the locked dependencies, runs tests, builds the
renderer and refreshes the desktop shortcut. It stops before launching if a step fails.
Local changes are preserved if Git cannot fast-forward. If you have an older modified
checkout, clone into a new directory and run the same updater there.

### Interrupted streams

Desktop retries a lost raw-chat connection once when no output has arrived. An interrupted
response after output is shown as a failure so an incomplete tool call is never executed.
If interruptions continue, check the selected model and the Gizmo Server logs.

### Build installers
```bash
# Linux (AppImage + tar.gz)
npm run dist:linux

# Windows (NSIS installer .exe + portable .zip)
npm run dist:win
```

### Run tests
```bash
npm test
```

## License & Credits

Licensed under the [MIT License](LICENSE).

Desktop input and GNOME Wayland / Linux / Windows native drivers incorporate MIT-licensed modules from [saadkamal/opensky](https://github.com/saadkamal/opensky) — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
