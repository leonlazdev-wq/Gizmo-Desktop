const path = require("node:path");
const fs = require("node:fs");
const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  globalShortcut,
  screen,
  desktopCapturer,
  shell,
  Tray,
  Menu,
  nativeImage,
} = require("electron");

const { loadSettings, loadPublicSettings, saveSettings, loadSessions, saveSessions } = require("./settings-store");
const { listSkills, createOrUpdateSkill, toggleSkill, deleteCustomSkill } = require("./skills-store");
const { listFiles, readFile, writeFile, revertFile, gitInfo, gitDiff, runCommand } = require("./workspace-tools");
const {
  addMemory,
  deleteLocalMemory,
  searchMemory,
  GIZMO_WEB_TOOL_DEFINITIONS,
  BROWSER_TOOL_DEFINITIONS,
  SKYDIVE_TOOL_DEFINITIONS,
} = require("./gizmo-tools");
const { dispatchDesktopTool, runAgentTurn } = require("./agent-loop");
const {
  loginGizmo,
  checkGizmoAuth,
  syncKeysToGizmoWeb,
  discoverModels,
  loadGizmoLocalModel,
  cleanBaseUrl,
  gizmoHeaders,
} = require("./provider-client");
const { DesktopDriver } = require("./skydive/desktop-driver");
const { SkydiveEngine } = require("./skydive/engine");
const { createHotkeyManager } = require("./skydive/hotkey-manager");

const APP_ICON_PATH = path.join(__dirname, "..", "assets", "icon.png");
const TRAY_ICON_PATH = path.join(__dirname, "..", "assets", "tray-icon.png");

let mainWindow = null;
let overlayWindow = null;
let skydiveHudWindow = null;
let tray = null;
let activeChatAbort = null;
let pendingToolApproval = null;
let skydiveEngine = null;
let desktopDriver = null;

// Single-instance lock + quiet Linux Wayland GPU logging
if (process.platform === "linux") {
  app.commandLine.appendSwitch("log-level", "3");
  if (process.env.XDG_SESSION_TYPE === "wayland" || process.env.WAYLAND_DISPLAY) {
    app.commandLine.appendSwitch("enable-features", "GlobalShortcutsPortal");
  }
}
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

if (process.platform !== "linux" || app.isPackaged) {
  if (process.defaultApp) {
    if (process.argv.length >= 2) {
      app.setAsDefaultProtocolClient("gizmo", process.execPath, [path.resolve(process.argv[1])]);
    }
  } else {
    app.setAsDefaultProtocolClient("gizmo");
  }
}

function handleDeepLink(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "gizmo:") return;
    const repo = parsed.searchParams.get("repo") || "";
    const server = parsed.searchParams.get("server") || "";
    const mode = parsed.searchParams.get("mode") || "";
    const patch = {};
    if (repo && fs.existsSync(repo)) patch.workspacePath = repo;
    if (server) patch.gizmoServerUrl = server;
    if (mode && ["code", "work", "agent", "skydive"].includes(mode)) patch.mode = mode;
    if (Object.keys(patch).length) {
      saveSettings(patch);
      mainWindow?.webContents.send("gizmo:deeplink", { repo, server, mode, settings: loadPublicSettings() });
    }
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  } catch {
    // Ignore invalid deep link
  }
}

function createOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) return overlayWindow;
  const primary = screen.getPrimaryDisplay();
  overlayWindow = new BrowserWindow({
    x: primary.bounds.x,
    y: primary.bounds.y,
    width: primary.bounds.width,
    height: primary.bounds.height,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, "overlay-preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.loadFile(path.join(__dirname, "overlay.html"));
  overlayWindow.on("closed", () => {
    overlayWindow = null;
  });
  return overlayWindow;
}

function createSkydiveHudWindow() {
  if (skydiveHudWindow && !skydiveHudWindow.isDestroyed()) return skydiveHudWindow;
  const primary = screen.getPrimaryDisplay();
  const hudWidth = 640;
  const hudHeight = 148;
  const x = Math.round(primary.workArea.x + (primary.workArea.width - hudWidth) / 2);
  const y = Math.round(primary.workArea.y + primary.workArea.height - hudHeight - 16);

  skydiveHudWindow = new BrowserWindow({
    x,
    y,
    width: hudWidth,
    height: hudHeight,
    transparent: true,
    frame: false,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    icon: fs.existsSync(APP_ICON_PATH) ? APP_ICON_PATH : undefined,
    webPreferences: {
      preload: path.join(__dirname, "skydive-hud-preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  skydiveHudWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  skydiveHudWindow.loadFile(path.join(__dirname, "skydive-hud.html"));
  skydiveHudWindow.on("closed", () => {
    skydiveHudWindow = null;
    mainWindow?.webContents.send("skydive:wake", { open: false, source: "closed" });
    sendOverlayCommand({ type: "edge_glow", active: false });
  });
  return skydiveHudWindow;
}

function isSkydiveHudVisible() {
  return Boolean(
    skydiveHudWindow && !skydiveHudWindow.isDestroyed() && skydiveHudWindow.isVisible(),
  );
}

function openSkydiveHud({ minimizeMain = true, mode, startListening = true, focusInput = false, source = "app" } = {}) {
  const selectedMode = mode || loadSettings().skydive?.executionMode || "act";
  const hud = createSkydiveHudWindow();
  sendOverlayCommand({ type: "edge_glow", active: true });
  if (minimizeMain && mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMinimized()) {
    try {
      mainWindow.minimize();
    } catch {
      // Ignore
    }
  }
  hud.show();
  hud.focus();
  mainWindow?.webContents.send("skydive:wake", { source, open: true });
  const sendState = () => {
    if (hud && !hud.isDestroyed()) {
      hud.webContents.send("skydive:hudState", { mode: selectedMode, startListening, focusInput });
    }
  };
  if (hud.webContents.isLoading()) {
    hud.webContents.once("did-finish-load", sendState);
  } else {
    sendState();
  }
  return { ok: true };
}

function closeSkydiveHud({ restoreMain = true } = {}) {
  if (skydiveEngine?.running) {
    skydiveEngine.stop("Closed Skydive overlay");
  }
  sendOverlayCommand({ type: "clear" });
  if (skydiveHudWindow && !skydiveHudWindow.isDestroyed()) {
    skydiveHudWindow.close();
    skydiveHudWindow = null;
  }
  if (restoreMain && mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
  return { ok: true };
}

function sendOverlayCommand(cmd) {
  try {
    if (cmd.type === "clear" || cmd.type === "clear_pointer" || cmd.type === "clear_drawings") {
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.webContents.send("skydive:overlay", cmd);
      }
      return;
    }
    const win = createOverlayWindow();
    if (win && !win.isDestroyed()) {
      win.showInactive();
      if (win.webContents.isLoading()) {
        win.webContents.once("did-finish-load", () => {
          if (!win.isDestroyed()) win.webContents.send("skydive:overlay", cmd);
        });
      } else {
        win.webContents.send("skydive:overlay", cmd);
      }
    }
  } catch {
    // Overlay is best-effort on restricted compositors
  }
}

const skydiveHotkeys = createHotkeyManager(globalShortcut, () => {
  openSkydiveHud({ minimizeMain: true, startListening: true, focusInput: true, source: "hotkey" });
});

function registerHotkeys(settings) {
  return skydiveHotkeys.configure(settings?.skydive?.hotkey);
}

function createMainWindow() {
  const settings = loadSettings();
  const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL || process.argv.includes("--dev"));
  const distIndex = path.join(__dirname, "..", "dist", "index.html");

  mainWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: "#09090b",
    title: "Gizmo Desktop",
    icon: fs.existsSync(APP_ICON_PATH) ? APP_ICON_PATH : undefined,
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (isDev || !fs.existsSync(distIndex)) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL || "http://127.0.0.1:5179");
  } else {
    mainWindow.loadFile(distIndex);
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
    if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.close();
    if (skydiveHudWindow && !skydiveHudWindow.isDestroyed()) skydiveHudWindow.close();
  });

  registerHotkeys(settings);
}

function createTray() {
  if (tray) return tray;
  try {
    const chosenIconPath = fs.existsSync(TRAY_ICON_PATH) ? TRAY_ICON_PATH : APP_ICON_PATH;
    const rawIcon = nativeImage.createFromPath(chosenIconPath);
    const trayIcon = rawIcon.isEmpty() ? rawIcon : rawIcon.resize({ width: 20, height: 20 });
    tray = new Tray(trayIcon);
    tray.setToolTip('Gizmo Desktop — Press Ctrl+Shift+G for "Hey Gizmo"');
    const showAndMode = (mode) => {
      if (!mainWindow || mainWindow.isDestroyed()) createMainWindow();
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      if (mode) {
        saveSettings({ mode });
        mainWindow.webContents.send("gizmo:deeplink", { mode, settings: loadPublicSettings() });
      }
    };
    const menu = Menu.buildFromTemplate([
      { label: "Open Gizmo Desktop", click: () => showAndMode(null) },
      {
        label: 'Launch "Hey Gizmo" Skydive Overlay',
        click: () => {
          openSkydiveHud({ minimizeMain: true, startListening: true, focusInput: true, source: "tray" });
        },
      },
      { type: "separator" },
      { label: "Code Mode", click: () => showAndMode("code") },
      { label: "Work Mode", click: () => showAndMode("work") },
      { label: "Agent Mode", click: () => showAndMode("agent") },
      { label: "Gizmo Hub", click: () => showAndMode("hub") },
      { type: "separator" },
      { label: "Quit Gizmo Desktop", click: () => app.quit() },
    ]);
    tray.setContextMenu(menu);
    tray.on("click", () => showAndMode(null));
  } catch {
    // Tray is optional on minimal Linux window managers
  }
  return tray;
}

app.whenReady().then(() => {
  try {
    const { session } = require("electron");
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      if (["media", "audioCapture", "microphone", "clipboard-read"].includes(permission)) {
        return callback(true);
      }
      callback(false);
    });
  } catch {
    // Ignore if session handler unavailable
  }

  desktopDriver = new DesktopDriver({
    electronScreen: screen,
    desktopCapturer,
    shell,
  });
  skydiveEngine = new SkydiveEngine({
    driver: desktopDriver,
    sendOverlay: sendOverlayCommand,
    isHudOpen: isSkydiveHudVisible,
    emitEvent: (evt) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("skydive:event", evt);
      }
      if (skydiveHudWindow && !skydiveHudWindow.isDestroyed()) {
        skydiveHudWindow.webContents.send("skydive:event", evt);
      }
    },
    minimizeHost: () => {
      try {
        if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMinimized()) {
          mainWindow.minimize();
        }
      } catch {
        // Ignore
      }
    },
    restoreHost: () => {
      try {
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
      } catch {
        // Ignore
      }
    },
  });

  createMainWindow();
  createTray();

  const deepLinkArg = process.argv.find((a) => typeof a === "string" && a.startsWith("gizmo://"));
  if (deepLinkArg) handleDeepLink(deepLinkArg);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on("second-instance", (_evt, argv) => {
  const link = argv.find((a) => typeof a === "string" && a.startsWith("gizmo://"));
  if (link) handleDeepLink(link);
  else if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.on("will-quit", () => {
  skydiveHotkeys.close();
  skydiveEngine?.stop("App closing");
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// ── IPC: Settings & Sessions (renderer ONLY receives masked secrets) ─────────

ipcMain.handle("settings:get", () => loadPublicSettings());
ipcMain.handle("settings:save", (_evt, patch) => {
  const updated = saveSettings(patch || {});
  if (patch?.skydive && Object.hasOwn(patch.skydive, "hotkey")) registerHotkeys(updated);
  return loadPublicSettings();
});
ipcMain.handle("sessions:get", () => loadSessions());
ipcMain.handle("sessions:save", (_evt, sessions) => saveSessions(sessions));

// ── IPC: Connections & Models ────────────────────────────────────────────────

ipcMain.handle("models:discover", async (_evt, overrideSettings) => {
  const settings = overrideSettings ? { ...loadSettings(), ...overrideSettings } : loadSettings();
  const discovered = await discoverModels(settings);
  if (
    !overrideSettings &&
    discovered?.auth?.authenticated &&
    discovered.auth.role &&
    (discovered.auth.role !== settings.gizmoRole ||
      (discovered.auth.username && discovered.auth.username !== settings.gizmoUsername))
  ) {
    saveSettings({
      gizmoUsername: discovered.auth.username || settings.gizmoUsername,
      gizmoRole: discovered.auth.role,
    });
  }
  return discovered;
});

ipcMain.handle("gizmo:login", async (_evt, { serverUrl, username, password }) => {
  const res = await loginGizmo(serverUrl, username, password);
  saveSettings({
    gizmoServerUrl: cleanBaseUrl(serverUrl),
    gizmoToken: res.token,
    gizmoUsername: res.username,
    gizmoRole: res.role,
  });
  return { username: res.username, role: res.role, settings: loadPublicSettings() };
});

ipcMain.handle("gizmo:logout", () => {
  saveSettings({ gizmoToken: "__CLEAR__", gizmoUsername: "", gizmoRole: "" });
  return loadPublicSettings();
});

ipcMain.handle("gizmo:checkAuth", async () => {
  const settings = loadSettings();
  const auth = await checkGizmoAuth(settings);
  if (auth.authenticated) {
    saveSettings({
      gizmoUsername: auth.username,
      gizmoRole: auth.role,
    });
  } else if (auth.serverOnline && auth.expired) {
    saveSettings({
      gizmoToken: "__CLEAR__",
      gizmoUsername: "",
      gizmoRole: "",
    });
  }
  return {
    authenticated: auth.authenticated,
    username: auth.username,
    role: auth.role,
    serverOnline: auth.serverOnline,
    settings: loadPublicSettings(),
  };
});

ipcMain.handle("gizmo:syncKeys", async () => {
  const settings = loadSettings();
  return syncKeysToGizmoWeb(settings);
});

ipcMain.handle("gizmo:loadLocalModel", async (_evt, model) => {
  const settings = loadSettings();
  const filename = String(model || "").trim();
  if (settings.activeProvider !== "gizmo" || settings.activeModel !== `local:${filename}`) {
    return { error: "Select the original Gizmo local model before loading it." };
  }
  const answer = await dialog.showMessageBox(mainWindow, {
    type: "warning",
    title: "Load selected Gizmo model",
    message: `Load ${filename} on the Gizmo server?`,
    detail: "This can replace the model currently running on the shared server and may interrupt other users.",
    buttons: ["Cancel", "Load model"],
    defaultId: 0,
    cancelId: 0,
  });
  if (answer.response !== 1) return { canceled: true };
  try {
    return await loadGizmoLocalModel(settings, filename);
  } catch (error) {
    return { error: error.message || "Model loading failed." };
  }
});

// ── IPC: Chat / Code Mode / Work Mode Agent ──────────────────────────────────

function startSkydiveTask(payload = {}, { openHud = false } = {}) {
  const settings = loadSettings();
  if (!String(payload.goal || "").trim()) return { ok: false, error: "Enter a Skydive command first." };
  if (skydiveEngine.running) return { ok: false, error: "A Skydive task is already running." };
  if (openHud) {
    const mode = payload.executionMode || settings.skydive?.executionMode || "act";
    openSkydiveHud({
      minimizeMain: settings.skydive?.autoMinimize !== false && mode === "act",
      mode, startListening: false, focusInput: false,
    });
  }
  skydiveEngine.run({ ...payload, settings }).catch((error) => {
    console.error("Skydive could not start:", error.message);
  });
  return { ok: true };
}

function buildSkydiveHandlers(settings, { provider, model } = {}) {
  return {
    run: ({ goal, executionMode, typingSpeed }) => {
      const result = startSkydiveTask({
        goal, executionMode, typingSpeed,
        provider: provider || settings.activeProvider, model: model || settings.activeModel,
      }, { openHud: true });
      return { ...result, started: result.ok, goal };
    },
    screenshot: async () => desktopDriver.captureScreen(),
  };
}

async function handleAgentRun(evt, payload = {}, eventChannel = "chat:event") {
  if (activeChatAbort) {
    activeChatAbort.abort(new Error("Superseded"));
  }
  if (pendingToolApproval) {
    pendingToolApproval.resolve(false);
    pendingToolApproval = null;
  }
  const ctrl = new AbortController();
  activeChatAbort = ctrl;
  const settings = loadSettings();
  const provider = payload.provider || settings.activeProvider;
  const model = payload.model || settings.activeModel;

  try {
    const result = await runAgentTurn({
      settings,
      mode: payload.mode || settings.mode || "code",
      effort: payload.effort || settings.effort || "medium",
      provider,
      model,
      workspacePath: payload.workspacePath ?? settings.workspacePath,
      history: payload.history || [],
      userMessage: payload.message || payload.userMessage || "",
      attachments: Array.isArray(payload.attachments) ? payload.attachments : [],
      skydiveEnabled: Boolean(payload.skydiveEnabled),
      goalModeEnabled: Boolean(payload.goalModeEnabled),
      browserAgentEnabled: Boolean(payload.browserAgentEnabled),
      skydiveHandlers: buildSkydiveHandlers(settings, { provider, model }),
      signal: ctrl.signal,
      requestApproval: () =>
        new Promise((resolve) => {
          pendingToolApproval = { resolve };
        }),
      onEvent: (event) => {
        evt.sender.send(eventChannel, { requestId: payload.requestId, ...event });
      },
    });
    return { ok: true, ...result };
  } catch (err) {
    const message = ctrl.signal.aborted ? "Stopped by user." : err.message;
    evt.sender.send(eventChannel, {
      requestId: payload.requestId,
      type: "error",
      error: message,
    });
    return { ok: false, error: message };
  } finally {
    if (activeChatAbort === ctrl) activeChatAbort = null;
    pendingToolApproval = null;
  }
}

ipcMain.handle("chat:send", async (evt, payload) => handleAgentRun(evt, payload, "chat:event"));
ipcMain.handle("agent:run", async (evt, payload) => handleAgentRun(evt, payload, "agent:event"));

ipcMain.handle("dialog:pickAttachments", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openFile", "multiSelections"],
    title: "Attach Files or Images",
  });
  if (result.canceled || !result.filePaths.length) {
    return { canceled: true, attachments: [] };
  }

  const IMAGE_MIME = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
  };
  const MAX_TEXT_BYTES = 256 * 1024;
  const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
  const attachments = [];

  for (const filePath of result.filePaths) {
    try {
      const st = fs.statSync(filePath);
      if (!st.isFile()) continue;
      const name = path.basename(filePath);
      const ext = path.extname(name).toLowerCase();
      const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      if (IMAGE_MIME[ext]) {
        if (st.size <= MAX_IMAGE_BYTES) {
          const b64 = fs.readFileSync(filePath).toString("base64");
          attachments.push({
            id,
            kind: "file",
            name,
            path: filePath,
            size: st.size,
            mimeType: IMAGE_MIME[ext],
            dataUrl: `data:${IMAGE_MIME[ext]};base64,${b64}`,
          });
        } else {
          attachments.push({ id, kind: "file", name, path: filePath, size: st.size, mimeType: IMAGE_MIME[ext] });
        }
        continue;
      }

      if (st.size <= MAX_TEXT_BYTES) {
        const buf = fs.readFileSync(filePath);
        const isBinary = buf.subarray(0, Math.min(buf.length, 4096)).includes(0);
        if (!isBinary) {
          attachments.push({
            id,
            kind: "file",
            name,
            path: filePath,
            size: st.size,
            mimeType: "text/plain",
            content: buf.toString("utf8"),
          });
          continue;
        }
      }

      attachments.push({ id, kind: "file", name, path: filePath, size: st.size, mimeType: "application/octet-stream" });
    } catch {
      // Skip unreadable files
    }
  }

  return { canceled: false, attachments };
});

ipcMain.handle("context:captureScreen", async () => {
  try {
    const shot = await desktopDriver.captureScreen();
    const dataUrl = String(shot?.dataUrl || "");
    const base64Bytes = dataUrl.includes(",") ? Math.floor((dataUrl.length - dataUrl.indexOf(",") - 1) * 0.75) : 0;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(11, 19);
    return {
      ok: true,
      attachment: {
        id: `shot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: "screenshot",
        name: `screen-${stamp}.png`,
        dataUrl,
        width: shot?.width,
        height: shot?.height,
        size: base64Bytes,
        mimeType: "image/png",
      },
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle("chat:approveTool", (_evt, { approved, alwaysAllow = false } = {}) => {
  if (approved && alwaysAllow) {
    saveSettings({ code: { approvalMode: "full_auto" } });
  }
  if (pendingToolApproval) {
    const p = pendingToolApproval;
    pendingToolApproval = null;
    p.resolve({ approved: Boolean(approved), alwaysAllow: Boolean(alwaysAllow) });
  }
  return { ok: true, settings: approved && alwaysAllow ? loadPublicSettings() : undefined };
});

ipcMain.handle("chat:abort", () => {
  if (pendingToolApproval) {
    pendingToolApproval.resolve(false);
    pendingToolApproval = null;
  }
  if (activeChatAbort) {
    activeChatAbort.abort(new Error("Stopped by user"));
    activeChatAbort = null;
  }
  return { ok: true };
});

// ── IPC: Workspace (Code Mode) ───────────────────────────────────────────────

ipcMain.handle("workspace:pick", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory"],
    title: "Select Project Folder or Git Repository",
  });
  if (result.canceled || !result.filePaths.length) return { canceled: true };
  const folder = result.filePaths[0];
  saveSettings({ workspacePath: folder });
  return { canceled: false, path: folder };
});

ipcMain.handle("workspace:files", (_evt, { workspacePath, dir }) => {
  try {
    return { ok: true, ...listFiles(workspacePath, dir || ".") };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle("workspace:read", (_evt, { workspacePath, relPath }) => {
  try {
    return { ok: true, ...readFile(workspacePath, relPath, 1, 500) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle("workspace:write", (_evt, { workspacePath, relPath, content }) => {
  try {
    return { ok: true, ...writeFile(workspacePath, relPath, content) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle("workspace:revert", (_evt, { workspacePath, relPath, revision }) => {
  try {
    return { ok: true, ...revertFile(workspacePath, relPath, revision) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ── IPC: Gizmo Tools & Memory ────────────────────────────────────────────────

ipcMain.handle("tools:catalog", () => [
  ...GIZMO_WEB_TOOL_DEFINITIONS,
  ...BROWSER_TOOL_DEFINITIONS,
  ...SKYDIVE_TOOL_DEFINITIONS,
]);

ipcMain.handle("tools:run", async (evt, { name, params }) => {
  try {
    const settings = loadSettings();
    return await dispatchDesktopTool(name, params || {}, {
      workspacePath: settings.workspacePath,
      settings,
      skydiveHandlers: buildSkydiveHandlers(settings),
      onEvent: (event) => {
        if (event && ["browser_activated", "browser_update", "skydive_activated"].includes(event.type)) {
          evt.sender.send("chat:event", event);
        }
      },
    });
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle("memory:list", async (_evt, { query } = {}) => {
  const settings = loadSettings();
  return searchMemory(query || "", settings);
});

ipcMain.handle("memory:add", async (_evt, { fact }) => {
  const settings = loadSettings();
  return addMemory(fact, settings);
});

ipcMain.handle("memory:delete", (_evt, { id }) => {
  return { ok: true, items: deleteLocalMemory(id) };
});

ipcMain.handle("workspace:git", async (_evt, { workspacePath }) => {
  return gitInfo(workspacePath);
});

ipcMain.handle("workspace:diff", async (_evt, { workspacePath, relPath }) => {
  return gitDiff(workspacePath, relPath || "");
});

ipcMain.handle("workspace:run", async (_evt, { workspacePath, command }) => {
  return runCommand(workspacePath, command, 30000);
});

// ── IPC: Skills Studio ───────────────────────────────────────────────────────

ipcMain.handle("skills:list", () => listSkills());
ipcMain.handle("skills:save", (_evt, skill) => {
  const saved = createOrUpdateSkill(skill);
  return { saved, skills: listSkills() };
});
ipcMain.handle("skills:toggle", (_evt, { id, enabled }) => toggleSkill(id, enabled));
ipcMain.handle("skills:delete", (_evt, { slug }) => deleteCustomSkill(slug));

ipcMain.handle("skills:fetchRemote", async () => {
  const settings = loadSettings();
  const base = cleanBaseUrl(settings.gizmoServerUrl);
  if (!base) return { ok: false, skills: [] };
  try {
    const resp = await fetch(`${base}/api/skills/list`, {
      headers: gizmoHeaders(settings),
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) return { ok: false, skills: [] };
    const data = await resp.json();
    return { ok: true, skills: data.skills || data || [] };
  } catch {
    return { ok: false, skills: [] };
  }
});

// ── IPC: Gizmo Agent Mode v3 Bridge ──────────────────────────────────────────

async function callGizmoAgent(endpoint, method = "GET", body = undefined) {
  const settings = loadSettings();
  const base = cleanBaseUrl(settings.gizmoServerUrl);
  if (!base) throw new Error("Gizmo server URL not configured");
  const resp = await fetch(`${base}${endpoint}`, {
    method,
    headers: gizmoHeaders(settings),
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
  return data;
}

ipcMain.handle("gizmoAgent:status", async () => {
  try {
    return { ok: true, ...(await callGizmoAgent("/api/agentic/v3/status", "GET")) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle("gizmoAgent:start", async (_evt, opts = {}) => {
  try {
    return { ok: true, ...(await callGizmoAgent("/api/agentic/v3/start", "POST", opts)) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle("gizmoAgent:task", async (_evt, { task, speedMode }) => {
  try {
    const prefix =
      speedMode === "human"
        ? "Type slowly like a human with natural pauses. "
        : "Go as fast as you can with no pauses. ";
    return {
      ok: true,
      ...(await callGizmoAgent("/api/agentic/v3/task", "POST", {
        task: prefix + String(task || ""),
      })),
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle("gizmoAgent:stop", async () => {
  try {
    return { ok: true, ...(await callGizmoAgent("/api/agentic/v3/stop", "POST", {})) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ── IPC: Skydive ("Hey Gizmo") Desktop Control ───────────────────────────────

ipcMain.handle("skydive:capabilities", () => desktopDriver.getCapabilities());
ipcMain.handle("skydive:startupStatus", () => skydiveHotkeys.status());

ipcMain.handle("skydive:screenshot", async () => {
  try {
    const shot = await desktopDriver.captureScreen();
    return { ok: true, ...shot };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle("skydive:openHud", (_evt, opts = {}) => openSkydiveHud(opts));
ipcMain.handle("skydive:closeHud", (_evt, opts = {}) => closeSkydiveHud(opts));
ipcMain.handle("skydive:clearDrawings", () => {
  skydiveEngine?.clearDrawings();
  return { ok: true };
});
ipcMain.handle("skydive:draw", (_evt, { items } = {}) => {
  if (Array.isArray(items) && items.length) {
    sendOverlayCommand({ type: "draw", items });
  }
  return { ok: true };
});

ipcMain.handle("skydive:run", async (_evt, payload = {}) => startSkydiveTask(payload));
ipcMain.handle("skydive:start", async (_evt, payload = {}) => startSkydiveTask(payload, { openHud: true }));

ipcMain.handle("skydive:stop", () => {
  skydiveEngine.stop("Stopped by user");
  return { ok: true };
});

ipcMain.handle("skydive:approve", (_evt, { approved }) => {
  skydiveEngine.resolveApproval(Boolean(approved));
  return { ok: true };
});

ipcMain.handle("shell:openExternal", (_evt, url) => {
  if (typeof url === "string" && (url.startsWith("https://") || url.startsWith("http://"))) {
    return shell.openExternal(url);
  }
  return false;
});
