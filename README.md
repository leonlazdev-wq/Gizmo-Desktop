# Gizmo Desktop

**Gizmo Desktop** is an open-source, cross-platform AI studio for **Linux** and **Windows** — combining an Antigravity/Codex-style coding & work environment with **Agent Mode** browser automation and **"Hey Gizmo" Skydive** real-time desktop control.

## Highlights

- **Code Mode** — Open any local repository, browse files, inspect live Git diffs, run terminal commands, and let Gizmo read, edit, and test your codebase directly.
- **Work Mode** — Distraction-free writing, research, scratchpad canvas, markdown export, and full Gizmo Server web tools.
- **Agent Mode** — Built-in autonomous browser control connected to your Gizmo Server, with **Fast Mode (instant)** and **Human Mode (paced)** typing toggles.
- **Gizmo Skydive** — Real-time visual desktop control powered by [Opensky](https://github.com/saadkamal/opensky)'s MIT-licensed Linux (GNOME Wayland / X11 / Hyprland) and Windows native input engine:
  - Press `Ctrl+Shift+G` from anywhere to open the command bar and dictate a task.
  - One unified mode that can act, guide, draw, and explain within the same task.
  - Fast browser-tab opening for common websites and direct web searches.
  - OCR-assisted targeting for visible buttons and links, with coordinate targeting as a fallback.
  - Transparent click-through on-screen pointer, click ripples, target boxes, and live captions.
  - Safety approval gates before destructive / send / purchase / submit actions + `Esc` emergency stop.
- **Models & Effort** — Connect to your **Gizmo Server** (home GPU + cloud providers), local **Ollama**, **llama.cpp (`llama-server`)**, **LM Studio**, or direct API keys. Switch reasoning **Effort** (`Low` / `Med` / `High` / `Max`) right in the composer.
- **Skills Studio** — Toggle built-in skills, create custom skills and use skills supplied by an open project. Gizmo matches skills to each request and shows the selected skills below the response.
- **`gizmo://` Deep Links** — Launch directly from the Gizmo web app into a repo or server (`gizmo://open?server=...&repo=...`).

## Quick Start (Linux & Windows)

### Prerequisites
- **Node.js 22.22.2+**
- On **Linux X11**: `xdotool` (for desktop clicks/typing in Skydive)
- On **Linux GNOME Wayland**: Python 3 + XDG Desktop Portal (built into GNOME; grant Screen Sharing when prompted)
- Optional for **Skydive text targeting**: Tesseract OCR available as `tesseract` on `PATH` (for Fedora: `sudo dnf install tesseract`)
- On **Windows**: Native Win32 input via `koffi` works out of the box

### Run from source
```bash
git clone https://github.com/leonlazdev-wq/Gizmo-Desktop.git
cd Gizmo-Desktop
npm ci
npm start
```

### Fedora

Install Node.js 22.22.2 or newer, Git, Python and the Vulkan build tools, then install the desktop app.

```bash
sudo dnf install -y git nodejs python3 cmake gcc gcc-c++ vulkan-loader-devel glslc
node --version
cd "$HOME"
git clone https://github.com/leonlazdev-wq/Gizmo-Desktop.git
cd Gizmo-Desktop
npm ci
bash scripts/install-skydive-speech.sh
npm run install:shortcut
npm start
```

The speech setup downloads the multilingual Whisper Large-v3 Turbo Q5 model from
Hugging Face, checks its SHA-256, and builds the local whisper.cpp runtime with
Vulkan. The model stays in `~/.gizmo-desktop/speech/`; audio for Skydive speech
recognition is processed by that local runtime. The first model load can take a
few seconds. Language is detected automatically for each phrase, including
English and Swedish; you can switch between supported languages while speaking.
Windows and macOS keep the existing system speech-recognition fallback; the
Vulkan model installer currently targets Fedora and other Linux distributions.

The app launches in the background. Select **Sign In** to connect to
**https://gizmo-ai.com**. New installations use the public address by default.
If an existing installation points to localhost, choose **Use public Gizmo**
in the sign-in dialog. You can still enter a different server address.
On Wayland, allow the desktop sharing prompt when using Skydive.
If the app fails to start, check `~/.local/state/gizmo-desktop/launch.log` or run
`npm run start:fg` to see startup output in the terminal.

### Start Skydive

- Open **Skydive** in the sidebar and select **Open command bar** to type a task.
- With Gizmo Desktop running, press **Ctrl+Shift+G** to open or focus the command bar and start dictation.
  On macOS, use the configured Command shortcut. The tray menu also opens it.
- Microphone buttons transcribe speech into the active command box. You can edit
  the text before sending it; speech alone does not run a desktop action or chat.
  In Skydive, press Enter in the command bar or **Launch Skydive** in the panel
  after reviewing the dictated command.
- Linux uses the local multilingual Whisper model; Windows and macOS use the
  system speech-recognition service. Typing remains available if speech
  recognition or microphone permission is unavailable.
- Select **Watch for replies** or dictate “watch the screen” and submit it to monitor for a new
  incoming message. Skydive shows three reply ideas; focus the reply box, dictate
  “type option two” or “send option two”, then press Enter to confirm. It only
  sends after the explicit send command. Reply suggestions follow the detected
  message language and can include emojis.
- Use **Settings → Skydive & Voice** to change the shortcut. If registration
  fails, the Skydive panel shows the error and any previous shortcut still active.

On Fedora GNOME Wayland, allow the desktop's shortcut prompt when it appears.
Install the application launcher with `npm run install:shortcut` if needed.
Shortcut availability depends on your desktop and its portal support.

### Recover a selected Home PC model

If Gizmo reports that the selected local model is no longer loaded, use
**Load selected model** in the chat. Confirm the shared server model change,
wait for loading to finish, then select **Continue work**. Loading can replace
the model currently serving other users. You can also select a different model
in the model picker. Server permissions and available memory still apply.

### Update and launch on Linux

Close Gizmo Desktop first, then run the updater from your cloned directory.

```bash
cd "$HOME/Gizmo-Desktop" && bash scripts/update.sh --launch
```

The updater fast-forwards `main`, installs the locked dependencies, runs tests, builds the
renderer and refreshes the desktop shortcut. It stops before launching if a step fails.
Local changes are preserved if Git cannot fast-forward. If you have an older modified
checkout, clone into a new directory and run the same updater there.

### Windows

Install Git and Node.js 22.22.2 or newer, then run these commands in PowerShell.

```powershell
cd $HOME
git clone https://github.com/leonlazdev-wq/Gizmo-Desktop.git
cd Gizmo-Desktop
npm ci
npm start
```

To update an existing checkout, close Gizmo Desktop first.

```powershell
cd "$HOME\Gizmo-Desktop"
node scripts/update-desktop.js --launch
```

The updater requires the `main` branch, pulls fast-forward updates, installs
the locked dependencies, runs tests and builds before launching. Omit
`--launch` to update without opening the app. The same Node updater also works
on Linux. The Linux shell updater additionally refreshes the desktop shortcut.

If PowerShell blocks the npm script, use `npm.cmd` for the same commands.

## Project instructions and skills

Open a repository with **Open folder** in Code Mode. Gizmo reads `AGENTS.md` in the
repository root and in the directories containing files it works on. It uses
`CLAUDE.md` as a fallback in each directory. More specific instructions take
precedence. Long instruction files can be read in full with the file tools.

Project skills are discovered in `.agents/skills/`, `.claude/skills/`,
`skills/` and `Skills/`. Each skill lives in a folder containing `SKILL.md`.
One level of category folders is also supported. For example, create
`.agents/skills/component-tests/SKILL.md` with the following content.

```markdown
---
name: Component Tests
description: Write focused tests for React components.
mode: code
triggers: react, component, test
---
Read the existing test conventions. Cover the main interaction and error states.
Run the relevant test command after changes.
```

The optional `mode` is `code`, `work` or `both` and defaults to `both`.
Gizmo can find additional skills with `list_skills` and read their instructions
with `read_skill`. Long skills are read in pages using `nextOffset`. Set
`enabled: false` in a project skill's front matter to exclude it.

For long conversations, Gizmo retains the current task and system instructions,
keeps recent tool results and summarizes older actions. Adjust the character
budget in **Settings → Code Mode** for your model's context window. The budget
is approximate and can be exceeded to retain essential instructions and the
latest tool result.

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

Installers are written to `release/`, separate from the renderer build in `dist/`.

### Run tests
```bash
npm test
npm run build:renderer
```

Run `npm run test:ui` on a desktop with Electron support to exercise the sign-in
dialog, settings, skills, streaming and continuation in an isolated profile.
GitHub Actions runs the unit tests and renderer build on Linux and Windows,
and the Electron UI smoke test on Windows.

For a graphical-session smoke test, run `npm run test:ui`. It builds the
renderer and checks Code Mode settings, the Skills Library, streaming events
and continuation in a hidden Electron window using temporary data and a
simulated backend.

GitHub Actions runs unit tests and renderer builds on Ubuntu and Windows with
Node.js 22 and 24. It also runs the Electron smoke test on Windows with Node.js 22.

Code Mode streams command output in the tool card. Stopping a turn also stops
its command process tree. Commands default to 30 seconds and can request up to
10 minutes for longer builds or tests.

Code Mode can apply a standard unified diff across text files with `apply_patch`.
Git must be installed. The tool shows a diff and offers per-file undo. Snippet
edits preserve line endings and ask for an explicit occurrence when a target repeats.

## Coding evaluation

The `coding-v3` suite contains seven JavaScript tasks covering bug fixes,
formatting, multi-file changes, regression tests, asynchronous caching and undo
history, including a multi-file refactor using a unified patch. Each task has independent checks. Run the scripted smoke test without
contacting a model.

```bash
node evals/coding-eval.js --demo
```

For a real Gizmo model run, configure a provider in Desktop, then explicitly
start the evaluation. Live runs may use your provider's quota or incur charges.

```bash
node evals/coding-eval.js --live --provider gizmo --model auto
```

The report includes task results, elapsed time, tool calls, tools used and selected skills.
The demo uses scripted answers and does not measure model quality. Seven tasks
provide a starting point for comparison and cannot establish overall parity.

To compare another coding tool, prepare a separate set of task folders. Give
the tool each folder and its `TASK.md`, then score the result.

```bash
node evals/coding-eval.js --prepare ./comparison-run
# Run the other tool in each task folder.
node evals/coding-eval.js --score ./comparison-run
```

Scoring executes the task code and tests. Use a disposable working environment
for code you have not reviewed. Keep model, effort and environment comparable
when interpreting results.

## License & Credits

Licensed under the [MIT License](LICENSE).

Desktop input and GNOME Wayland / Linux / Windows native drivers incorporate MIT-licensed modules from [saadkamal/opensky](https://github.com/saadkamal/opensky) — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
