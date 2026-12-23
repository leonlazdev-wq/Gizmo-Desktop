/**
 * Cross-platform desktop control driver powered by OpenSky's MIT-licensed
 * Linux (GNOME Wayland portal / Hyprland / X11) and Windows/macOS (koffi Win32/Quartz)
 * native modules, with Electron desktopCapturer screen capture support.
 *
 * Full action repertoire: click, double/triple click, right click, drag,
 * scrollAt, fast/human multi-line writeText, keyboard shortcuts, openUrl,
 * openApp, and focusWindow.
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, execFile } = require("node:child_process");
const { screenCoordinates, portalFrameDataUrl } = require("./screen-coordinates");
const { parseTesseractTsv, findScreenTextTarget } = require("./screen-targeting");

function isKdeDesktop(env = process.env) {
  return String(env.XDG_CURRENT_DESKTOP || "").toUpperCase().includes("KDE");
}

function execFilePromise(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, options, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        return reject(err);
      }
      resolve({ stdout, stderr });
    });
  });
}

function findExecutable(command, env = process.env) {
  const suffixes = process.platform === "win32" ? [".exe", ".cmd", ""] : [""];
  for (const dir of String(env.PATH || "").split(path.delimiter).filter(Boolean)) {
    for (const suffix of suffixes) {
      const candidate = path.join(dir, `${command}${suffix}`);
      try {
        fs.accessSync(candidate, process.platform === "win32" ? fs.constants.F_OK : fs.constants.X_OK);
        return candidate;
      } catch {
        // Continue through PATH without spawning a separate `which` process.
      }
    }
  }
  return "";
}

function resolveUnpackedPath(filePath) {
  const archived = `${path.sep}app.asar${path.sep}`;
  if (!String(filePath).includes(archived)) return filePath;
  const unpacked = String(filePath).replace(archived, `${path.sep}app.asar.unpacked${path.sep}`);
  return fs.existsSync(unpacked) ? unpacked : filePath;
}

function loadBundledOcr() {
  try {
    const { createWorker } = require("tesseract.js");
    const english = require("@tesseract.js-data/eng");
    return {
      createWorker,
      workerPath: resolveUnpackedPath(require.resolve("tesseract.js/src/worker-script/node/index.js")),
      langPath: resolveUnpackedPath(english.langPath),
    };
  } catch {
    return null;
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason || new Error("Aborted"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason || new Error("Aborted"));
      },
      { once: true },
    );
  });
}

class DesktopDriver {
  constructor({ electronScreen, desktopCapturer, nativeImage, shell, linuxOptions, setHudPointerPassthrough, bundledOcr } = {}) {
    this.electronScreen = electronScreen || null;
    this.desktopCapturer = desktopCapturer || null;
    this.nativeImage = nativeImage || null;
    this.shell = shell || null;
    this.linuxOptions = linuxOptions || {};
    this.setHudPointerPassthrough = setHudPointerPassthrough || null;
    this.platform = process.platform;
    this._linuxDriver = null;
    this._nativeDriver = null;
    this._coordinateSpace = null;
    this._tesseractPath = findExecutable("tesseract");
    this._bundledOcr = bundledOcr || loadBundledOcr();
    this._tesseractWorker = null;
    this._tesseractWorkerPromise = null;
    this._ocrRuntimeError = "";
    this._screenTextTargets = [];
    this._initPlatformDriver();
  }

  _initPlatformDriver() {
    if (this.platform === "linux") {
      try {
        const { linux } = require("./opensky/linux");
        this._linuxDriver = linux(process.env, undefined, this.linuxOptions);
      } catch (err) {
        this._driverError = err.message;
      }
    } else if (this.platform === "win32" || this.platform === "darwin") {
      try {
        this._nativeDriver = require("./opensky/native");
      } catch (err) {
        this._driverError = err.message;
      }
    }
  }

  getCapabilities() {
    const isWayland = Boolean(process.env.WAYLAND_DISPLAY);
    const desktop = process.env.XDG_CURRENT_DESKTOP || "";
    return {
      platform: this.platform,
      arch: os.arch(),
      sessionType:
        this.platform === "linux"
          ? isWayland
            ? `Wayland (${desktop || "Linux"})`
            : `X11 (${desktop || "Linux"})`
          : this.platform === "win32"
            ? "Windows Native (Win32)"
            : "macOS Quartz",
      driverReady: Boolean(this._linuxDriver || this._nativeDriver),
      driverError: this._driverError || null,
      screenTextReading: Boolean((this._tesseractPath || this._bundledOcr) && !this._ocrRuntimeError),
    };
  }

  close() {
    try {
      this._linuxDriver?.close?.();
    } catch {
      // The portal may already have ended as the desktop session closes.
    }
    const worker = this._tesseractWorker;
    this._tesseractWorker = null;
    this._tesseractWorkerPromise = null;
    Promise.resolve(worker?.terminate?.()).catch(() => {});
  }

  getDisplaySize() {
    if (this.electronScreen) {
      try {
        const primary = this.electronScreen.getPrimaryDisplay();
        return {
          width: primary.bounds.width,
          height: primary.bounds.height,
          scaleFactor: primary.scaleFactor || 1,
        };
      } catch {
        // Fallback below
      }
    }
    return { width: 1920, height: 1080, scaleFactor: 1 };
  }

  getDisplayBounds() {
    if (this.electronScreen) {
      try {
        const bounds = this.electronScreen.getPrimaryDisplay().bounds;
        if (bounds && bounds.width > 0 && bounds.height > 0) return bounds;
      } catch {
        // Fallback below
      }
    }
    return { x: 0, y: 0, ...this.getDisplaySize() };
  }

  normToPx(xNorm, yNorm) {
    const convert = this._coordinateSpace || screenCoordinates(this.getDisplayBounds());
    return convert(xNorm, yNorm);
  }

  async _ensurePortal() {
    if (this.platform === "linux" && this._linuxDriver?.gnome && typeof this._linuxDriver.open === "function") {
      await this._linuxDriver.open();
    }
  }

  async captureScreen(signal) {
    // On Wayland, use the same portal stream for vision and input. This keeps
    // model coordinates aligned with the monitor that received user approval.
    if (this.platform === "linux" && this._linuxDriver?.gnome) {
      await this._ensurePortal();
      const monitor = await this._linuxDriver.monitor();
      const frame = await this._linuxDriver.screenshot(undefined, signal);
      const x = monitor.positioned === false ? 0 : monitor.x;
      const y = monitor.positioned === false ? 0 : monitor.y;
      this._coordinateSpace = screenCoordinates({ x, y, width: monitor.width, height: monitor.height });
      return {
        dataUrl: portalFrameDataUrl(frame, this.nativeImage),
        width: frame.width,
        height: frame.height,
        source: "opensky_linux_portal",
      };
    }

    // On KDE Plasma Wayland, Spectacle captures the full desktop silently with zero portal prompt
    if (this.platform === "linux" && isKdeDesktop()) {
      const tmpFile = path.join(
        os.tmpdir(),
        `gizmo-skydive-shot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`,
      );
      try {
        await execFilePromise("spectacle", ["-f", "-b", "-n", "-o", tmpFile], {
          timeout: 6000,
          signal,
        });
        if (fs.existsSync(tmpFile)) {
          const buf = fs.readFileSync(tmpFile);
          try {
            fs.unlinkSync(tmpFile);
          } catch {
            // Ignore cleanup failure
          }
          if (buf.length > 0) {
            const { width, height } = this.getDisplaySize();
            return {
              dataUrl: `data:image/png;base64,${buf.toString("base64")}`,
              width,
              height,
              source: "kde_spectacle",
            };
          }
        }
      } catch {
        try {
          if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
        } catch {
          // Ignore
        }
      }
    }

    if (this.desktopCapturer) {
      try {
        const { width, height } = this.getDisplaySize();
        const thumbW = Math.min(1440, width);
        const thumbH = Math.round((thumbW / Math.max(1, width)) * height);
        const sources = await this.desktopCapturer.getSources({
          types: ["screen"],
          thumbnailSize: { width: thumbW, height: thumbH },
        });
        if (sources && sources.length > 0) {
          const jpg = sources[0].thumbnail.toJPEG(80);
          return {
            dataUrl: `data:image/jpeg;base64,${jpg.toString("base64")}`,
            width,
            height,
            source: "electron_desktop_capturer",
          };
        }
      } catch {
        // Fall through to OpenSky Linux screenshot helper
      }
    }

    if (this._linuxDriver && typeof this._linuxDriver.screenshot === "function") {
      const buf = await this._linuxDriver.screenshot(undefined, signal);
      if (Buffer.isBuffer(buf) && buf.length > 0) {
        const { width, height } = this.getDisplaySize();
        return {
          dataUrl: `data:image/png;base64,${buf.toString("base64")}`,
          width,
          height,
          source: "opensky_linux_portal",
        };
      }
    }

    throw new Error(
      "Could not capture screen. On Linux Wayland, allow screen sharing when prompted by the desktop portal.",
    );
  }

  async readScreenText(shot, signal) {
    this._screenTextTargets = [];
    if (!this._tesseractPath && !this._bundledOcr) {
      return { available: false, targets: [], reason: "Offline OCR is unavailable." };
    }
    if (signal?.aborted) throw signal.reason || new Error("Aborted");
    const match = String(shot?.dataUrl || "").match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) return { available: false, targets: [], reason: "The screenshot format is not supported for OCR." };

    if (!this._tesseractPath) {
      try {
        const worker = await this._getBundledOcrWorker();
        if (signal?.aborted) throw signal.reason || new Error("Aborted");
        const abortWorker = () => {
          if (this._tesseractWorker === worker) {
            this._tesseractWorker = null;
            this._tesseractWorkerPromise = null;
            worker.terminate().catch(() => {});
          }
        };
        signal?.addEventListener("abort", abortWorker, { once: true });
        try {
          const result = await worker.recognize(Buffer.from(match[2], "base64"), {}, { tsv: true });
          this._screenTextTargets = parseTesseractTsv(result.data?.tsv, shot.width, shot.height);
          return { available: true, targets: this._screenTextTargets };
        } finally {
          signal?.removeEventListener("abort", abortWorker);
        }
      } catch (err) {
        if (signal?.aborted) throw signal.reason || err;
        this._ocrRuntimeError = String(err.message || "Offline OCR failed").slice(0, 180);
        return { available: false, targets: [], reason: this._ocrRuntimeError };
      }
    }

    const tmpFile = path.join(os.tmpdir(), `gizmo-skydive-ocr-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${match[1] === "jpeg" ? "jpg" : "png"}`);
    try {
      fs.writeFileSync(tmpFile, Buffer.from(match[2], "base64"), { mode: 0o600 });
      const { stdout } = await execFilePromise(this._tesseractPath, [tmpFile, "stdout", "-l", "eng", "tsv"], {
        timeout: 5000,
        maxBuffer: 2 * 1024 * 1024,
        signal,
        windowsHide: true,
      });
      this._screenTextTargets = parseTesseractTsv(stdout, shot.width, shot.height);
      return { available: true, targets: this._screenTextTargets };
    } catch (err) {
      if (signal?.aborted) throw signal.reason || err;
      return { available: false, targets: [], reason: String(err.message || "OCR failed").slice(0, 180) };
    } finally {
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        // The temporary screenshot is private; best-effort cleanup on every OCR exit.
      }
    }
  }

  async _getBundledOcrWorker() {
    if (this._tesseractWorker) return this._tesseractWorker;
    if (!this._bundledOcr?.createWorker) throw new Error("Bundled OCR could not be loaded.");
    if (!this._tesseractWorkerPromise) {
      this._tesseractWorkerPromise = this._bundledOcr.createWorker("eng", 1, {
        workerPath: this._bundledOcr.workerPath,
        langPath: this._bundledOcr.langPath,
        cacheMethod: "none",
        logger: () => {},
      }).then((worker) => {
        this._tesseractWorker = worker;
        return worker;
      }).catch((err) => {
        this._tesseractWorkerPromise = null;
        throw err;
      });
    }
    return this._tesseractWorkerPromise;
  }

  async clickText(requestedText, hintX = 500, hintY = 500, signal) {
    const target = findScreenTextTarget(this._screenTextTargets, requestedText, hintX, hintY);
    if (!target) {
      throw new Error(`Could not find visible text “${String(requestedText || "").slice(0, 80)}”. Use a coordinate click instead.`);
    }
    await this.click(target.x, target.y, "left", 1, signal);
    return { text: target.text, x: target.x, y: target.y, confidence: target.confidence };
  }

  async move(xNorm, yNorm, signal) {
    await this._ensurePortal();
    const pt = this.normToPx(xNorm, yNorm);
    if (this._linuxDriver) {
      await this._linuxDriver.move(pt, signal);
    } else if (this._nativeDriver) {
      this._nativeDriver.move(pt);
    } else {
      throw new Error(this._driverError || "Desktop driver unavailable on this platform");
    }
    return pt;
  }

  async click(xNorm, yNorm, button = "left", count = 1, signal) {
    await this._ensurePortal();
    const pt = this.normToPx(xNorm, yNorm);
    await this._withHudPointerPassthrough(async () => {
      if (this._linuxDriver) {
        await this._linuxDriver.move(pt, signal);
        await this._linuxDriver.click(pt, button, count, signal);
      } else if (this._nativeDriver) {
        this._nativeDriver.move(pt);
        this._nativeDriver.click(pt, button, count);
      } else {
        throw new Error(this._driverError || "Desktop driver unavailable on this platform");
      }
    });
    return pt;
  }

  async _withHudPointerPassthrough(action) {
    if (typeof this.setHudPointerPassthrough !== "function") return action();
    this.setHudPointerPassthrough(true);
    try {
      // KWin applies a transparent Electron window's input region on the next
      // compositor frame. Portal-injected clicks sent immediately can still
      // land on the HUD during that transition.
      if (this.platform === "linux" && process.env.WAYLAND_DISPLAY && this._linuxDriver?.gnome) {
        await sleep(100);
      }
      return await action();
    } finally {
      this.setHudPointerPassthrough(false);
    }
  }

  async drag(fromX, fromY, toX, toY, signal) {
    const p1 = this.normToPx(fromX, fromY);
    const p2 = this.normToPx(toX, toY);
    if (this.platform === "linux" && !process.env.WAYLAND_DISPLAY && !this._linuxDriver?.gnome) {
      await this._withHudPointerPassthrough(() => new Promise((resolve, reject) => {
        execFile("xdotool", ["mousemove", "--sync", String(p1.x), String(p1.y), "mousedown", "1",
          "mousemove", "--sync", String(p2.x), String(p2.y), "mouseup", "1"],
        { timeout: 6000, signal }, (err) => (err ? reject(err) : resolve()));
      }));
      return { from: p1, to: p2 };
    }
    // Keep the HUD click-through for the entire gesture so it cannot absorb
    // a drag that crosses its visible rectangle.
    await this._withHudPointerPassthrough(async () => {
      await this.move(fromX, fromY, signal);
      const down = this._linuxDriver?.down || this._nativeDriver?.down;
      const up = this._linuxDriver?.up || this._nativeDriver?.up;
      if (down && up) {
        if (this._linuxDriver?.down) await this._linuxDriver.down(p1, "left", signal);
        else down.call(this._nativeDriver, p1, "left");
        try {
          await sleep(80, signal);
          await this.move(toX, toY, signal);
          await sleep(60, signal);
        } finally {
          if (this._linuxDriver?.up) await this._linuxDriver.up(p2, "left");
          else up.call(this._nativeDriver, p2, "left");
        }
      } else {
        if (this._linuxDriver) {
          await this._linuxDriver.click(p1, "left", 1, signal);
        } else if (this._nativeDriver) {
          this._nativeDriver.click(p1, "left", 1);
        }
        await sleep(100, signal);
        await this.move(toX, toY, signal);
      }
    });
    return { from: p1, to: p2 };
  }

  async scroll(dy = -350, signal, at = null) {
    await this._ensurePortal();
    if (at && Number.isFinite(at.x) && Number.isFinite(at.y)) {
      await this.move(at.x, at.y, signal);
    }
    const amount = Number(dy) || -350;
    await this._withHudPointerPassthrough(async () => {
      if (this._linuxDriver) {
        await this._linuxDriver.scroll(amount, signal);
      } else if (this._nativeDriver) {
        this._nativeDriver.scroll(amount);
      } else {
        throw new Error(this._driverError || "Desktop driver unavailable on this platform");
      }
    });
    return { dy: amount };
  }

  async _typeSegment(str, signal) {
    if (!str) return;
    if (this._linuxDriver) {
      await this._linuxDriver.type(str, signal);
    } else if (this._nativeDriver) {
      if (typeof this._nativeDriver.type === "function") {
        await this._nativeDriver.type(str);
      } else {
        for (const ch of str) {
          this._nativeDriver.key(ch.charCodeAt(0), true, true);
          this._nativeDriver.key(ch.charCodeAt(0), false, true);
        }
      }
    } else {
      throw new Error(this._driverError || "Desktop driver unavailable on this platform");
    }
  }

  /**
   * Type single-line or multi-line text reliably in either FAST (instant lines)
   * or HUMAN (natural per-character cadence + punctuation pauses) speed mode.
   */
  async type(text, signal, { speedMode = "fast", pressEnter = false } = {}) {
    await this._ensurePortal();
    const normalized = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    if (!normalized) return { typed: 0 };

    if (speedMode === "human") {
      for (const ch of normalized) {
        if (signal?.aborted) throw signal.reason || new Error("Aborted");
        if (ch === "\n") {
          await this.press("enter", signal);
          await sleep(180 + Math.random() * 240, signal);
        } else {
          await this._typeSegment(ch, signal);
          let delay = 55 + Math.random() * 75;
          if (".!?".includes(ch)) delay += 220 + Math.random() * 260;
          else if (",;:".includes(ch)) delay += 110 + Math.random() * 140;
          else if (ch === " " && Math.random() < 0.16) delay += 120 + Math.random() * 180;
          await sleep(delay, signal);
        }
      }
    } else {
      // FAST mode: send each line in a single shot, pressing Enter between lines
      const lines = normalized.split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (signal?.aborted) throw signal.reason || new Error("Aborted");
        if (lines[i]) await this._typeSegment(lines[i], signal);
        if (i < lines.length - 1) {
          await this.press("enter", signal);
        }
      }
    }

    if (pressEnter) {
      await this.press("enter", signal);
    }
    return { typed: normalized.length, speedMode };
  }

  async press(shortcut, signal) {
    await this._ensurePortal();
    const combo = String(shortcut || "").trim();
    if (!combo) return { pressed: "" };
    if (this._linuxDriver) {
      await this._linuxDriver.press(combo, signal);
    } else if (this._nativeDriver) {
      this._nativeDriver.press(combo);
    } else {
      throw new Error(this._driverError || "Desktop driver unavailable on this platform");
    }
    return { pressed: combo };
  }

  async browserAction(action, signal) {
    const modifier = this.platform === "darwin" ? "Command" : "Ctrl";
    const shortcuts = {
      browser_back: this.platform === "darwin" ? "Command+Left" : "Alt+Left",
      browser_forward: this.platform === "darwin" ? "Command+Right" : "Alt+Right",
      browser_reload: `${modifier}+R`,
    };
    const shortcut = shortcuts[String(action || "")];
    if (!shortcut) throw new Error(`Unsupported browser action: ${action}`);
    return this.press(shortcut, signal);
  }

  async _runKwinWindowAction(titleQuery, action, signal) {
    const safeQuery = String(titleQuery || "")
      .trim()
      .toLowerCase()
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"');
    if (!safeQuery) throw new Error("Window title is required");

    const pluginName = `gizmo_skydive_win_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const scriptPath = path.join(os.tmpdir(), `${pluginName}.js`);
    const jsBody = `
      (function () {
        var q = "${safeQuery}";
        var list = (typeof workspace.windowList === "function")
          ? workspace.windowList()
          : (typeof workspace.clientList === "function" ? workspace.clientList() : []);
        for (var i = 0; i < list.length; i++) {
          var w = list[i];
          var cap = String(w.caption || "").toLowerCase();
          var res = String(w.resourceName || "").toLowerCase();
          var cls = String(w.resourceClass || "").toLowerCase();
          if (cap.indexOf(q) !== -1 || res.indexOf(q) !== -1 || cls.indexOf(q) !== -1) {
            if ("${action}" === "minimize") {
              w.minimized = true;
            } else if ("${action}" === "maximize") {
              w.minimized = false;
              if (typeof w.setMaximize === "function") w.setMaximize(true, true);
              workspace.activeWindow = w;
            } else if ("${action}" === "focus") {
              w.minimized = false;
              workspace.activeWindow = w;
            } else if ("${action}" === "close") {
              if (typeof w.closeWindow === "function") w.closeWindow();
            }
            break;
          }
        }
      })();
    `;
    fs.writeFileSync(scriptPath, jsBody, "utf8");
    try {
      const { stdout } = await execFilePromise(
        "gdbus",
        [
          "call",
          "--session",
          "--dest",
          "org.kde.KWin",
          "--object-path",
          "/Scripting",
          "--method",
          "org.kde.kwin.Scripting.loadScript",
          scriptPath,
          pluginName,
        ],
        { timeout: 4000, signal },
      );
      const idMatch = String(stdout || "").match(/(\d+)/);
      if (!idMatch) throw new Error("KWin did not return a script id");
      const scriptId = idMatch[1];
      await execFilePromise(
        "gdbus",
        [
          "call",
          "--session",
          "--dest",
          "org.kde.KWin",
          "--object-path",
          `/Scripting/Script${scriptId}`,
          "--method",
          "org.kde.kwin.Script.run",
        ],
        { timeout: 4000, signal },
      );
      await execFilePromise(
        "gdbus",
        [
          "call",
          "--session",
          "--dest",
          "org.kde.KWin",
          "--object-path",
          "/Scripting",
          "--method",
          "org.kde.kwin.Scripting.unloadScript",
          pluginName,
        ],
        { timeout: 4000, signal },
      ).catch(() => {});
      return { ok: true, action, window: titleQuery, via: "kwin_scripting" };
    } finally {
      try {
        fs.unlinkSync(scriptPath);
      } catch {
        // Ignore
      }
    }
  }

  async _runWindowsWindowAction(titleQuery, action, signal) {
    const safe = String(titleQuery || "").replace(/["'`$]/g, "").trim();
    if (!safe) throw new Error("Window title is required");
    const swCode = action === "minimize" ? 6 : action === "maximize" ? 3 : 9;
    const ps =
      action === "close"
        ? `Get-Process | Where-Object { $_.MainWindowTitle -like '*${safe}*' -or $_.ProcessName -like '*${safe}*' } | ForEach-Object { $_.CloseMainWindow() | Out-Null }`
        : `Add-Type -Name Win32Show -Namespace Gizmo -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);'; Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.MainWindowTitle -like '*${safe}*' -or $_.ProcessName -like '*${safe}*') } | ForEach-Object { [Gizmo.Win32Show]::ShowWindow($_.MainWindowHandle, ${swCode}) | Out-Null; if (${swCode} -ne 6) { [Gizmo.Win32Show]::SetForegroundWindow($_.MainWindowHandle) | Out-Null } }`;
    await execFilePromise("powershell", ["-NoProfile", "-Command", ps], {
      timeout: 5000,
      signal,
    }).catch(() => {});
    return { ok: true, action, window: safe, via: "win32" };
  }

  async minimizeWindow(titleQuery, signal) {
    const query = String(titleQuery || "").trim();
    if (!query) throw new Error("Window title is required");
    if (this.platform === "linux") {
      if (isKdeDesktop()) {
        try {
          return await this._runKwinWindowAction(query, "minimize", signal);
        } catch {
          // Fall through to wmctrl/xdotool
        }
      }
      try {
        await execFilePromise("wmctrl", ["-r", query, "-b", "add,hidden"], { timeout: 4000, signal });
        return { minimized: query, via: "wmctrl" };
      } catch {
        try {
          await execFilePromise("xdotool", ["search", "--name", query, "windowminimize"], {
            timeout: 4000,
            signal,
          });
          return { minimized: query, via: "xdotool" };
        } catch {
          throw new Error(`Could not minimize "${query}" programmatically — click its minimize button instead.`);
        }
      }
    }
    if (this.platform === "win32") {
      return this._runWindowsWindowAction(query, "minimize", signal);
    }
    return { minimized: query };
  }

  async maximizeWindow(titleQuery, signal) {
    const query = String(titleQuery || "").trim();
    if (!query) throw new Error("Window title is required");
    if (this.platform === "linux") {
      if (isKdeDesktop()) {
        try {
          return await this._runKwinWindowAction(query, "maximize", signal);
        } catch {
          // Fall through
        }
      }
      await execFilePromise("wmctrl", ["-r", query, "-b", "add,maximized_vert,maximized_horz"], {
        timeout: 4000,
        signal,
      });
      return { maximized: query, via: "wmctrl" };
    }
    if (this.platform === "win32") {
      return this._runWindowsWindowAction(query, "maximize", signal);
    }
    return { maximized: query };
  }

  async closeWindow(titleQuery, signal) {
    const query = String(titleQuery || "").trim();
    if (!query) throw new Error("Window title is required");
    if (this.platform === "linux") {
      if (isKdeDesktop()) {
        try {
          return await this._runKwinWindowAction(query, "close", signal);
        } catch {
          // Fall through
        }
      }
      await execFilePromise("wmctrl", ["-c", query], { timeout: 4000, signal });
      return { closed: query, via: "wmctrl" };
    }
    if (this.platform === "win32") {
      return this._runWindowsWindowAction(query, "close", signal);
    }
    return { closed: query };
  }

  async focusWindow(titleQuery, signal) {
    const query = String(titleQuery || "").trim();
    if (!query) throw new Error("Window title is required");
    if (this.platform === "linux") {
      if (isKdeDesktop()) {
        try {
          return await this._runKwinWindowAction(query, "focus", signal);
        } catch {
          // Fall through
        }
      }
      return new Promise((resolve, reject) => {
        execFile("wmctrl", ["-a", query], { timeout: 4000, signal }, (err) => {
          if (!err) return resolve({ focused: query });
          execFile(
            "xdotool",
            ["search", "--name", query, "windowactivate"],
            { timeout: 4000, signal },
            (err2) =>
              err2
                ? reject(new Error(`Could not focus "${query}" (install wmctrl or xdotool)`))
                : resolve({ focused: query }),
          );
        });
      });
    }
    if (this.platform === "win32") {
      return this._runWindowsWindowAction(query, "focus", signal);
    }
    return { focused: query };
  }

  async openUrl(url) {
    const raw = String(url || "").trim();
    const parsed = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
    if (!["http:", "https:"].includes(parsed.protocol)) {
      throw new Error("Blocked non-HTTP URL");
    }
    // Fast path: if a browser is already running, ask it to open a new tab.
    // This avoids slow app-launch and reuses the existing Chrome/Chromium window.
    const browserBins = this.platform === "win32"
      ? ["chrome", "msedge", "brave"]
      : this.platform === "darwin"
        ? ["Google Chrome", "Chromium", "Brave Browser", "Microsoft Edge"]
        : ["google-chrome-stable", "google-chrome", "chromium-browser", "chromium", "brave-browser", "microsoft-edge"];
    const trySpawn = (cmd, args) => new Promise((resolve) => {
      let settled = false;
      let timer;
      const finish = (started) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(started);
      };
      try {
        const child = spawn(cmd, args, { detached: true, stdio: "ignore" });
        child.once("error", () => finish(false));
        child.once("spawn", () => {
          try { child.unref(); } catch {}
          finish(true);
        });
        timer = setTimeout(() => finish(false), 1200);
      } catch {
        finish(false);
      }
    });

    if (this.platform === "win32") {
      // 'start' will reuse existing default browser
      await trySpawn("cmd", ["/c", "start", "", parsed.href]);
      return { opened: parsed.href, mode: "default-browser" };
    }

    if (this.platform === "darwin") {
      if (this.shell && typeof this.shell.openExternal === "function") {
        await this.shell.openExternal(parsed.href);
        return { opened: parsed.href, mode: "default-browser" };
      }
      if (!(await trySpawn("open", [parsed.href]))) {
        throw new Error("Could not start a browser to open that website.");
      }
      return { opened: parsed.href, mode: "default-browser" };
    }

    // Try known browser binaries first (reuses existing session via remote)
    for (const bin of browserBins) {
      const executable = findExecutable(bin);
      if (!executable) continue;
      const ok = await trySpawn(executable, [parsed.href]);
      if (ok) return { opened: parsed.href, mode: "browser-bin", browser: bin };
    }

    // Fallback to xdg-open (default browser)
    if (this.shell && typeof this.shell.openExternal === "function") {
      try {
        await this.shell.openExternal(parsed.href);
        return { opened: parsed.href, mode: "shell-openExternal" };
      } catch {
        // Try the Linux desktop launcher below if Electron's shell bridge is unavailable.
      }
    }
    if (!(await trySpawn("xdg-open", [parsed.href]))) {
      throw new Error("Could not start a browser to open that website.");
    }
    return { opened: parsed.href, mode: "xdg-open" };
  }

  async openApp(appName) {
    const name = String(appName || "").trim();
    if (!name) throw new Error("App name is required");
    if (this.platform === "win32") {
      try {
        const { launchWindowsApp } = require("./opensky/windows-apps");
        if (typeof launchWindowsApp === "function") {
          await launchWindowsApp(name);
          return { opened: name };
        }
      } catch {
        // Fallback
      }
      spawn("cmd", ["/c", "start", "", name], { detached: true, stdio: "ignore" }).unref();
      return { opened: name };
    }
    if (this.platform === "linux") {
      const bin = name.toLowerCase().replace(/[^a-z0-9._-]/g, "");
      if (!bin) throw new Error(`Invalid app executable name: ${name}`);
      spawn(bin, [], { detached: true, stdio: "ignore" }).unref();
      return { opened: bin };
    }
    spawn("open", ["-a", name], { detached: true, stdio: "ignore" }).unref();
    return { opened: name };
  }
}

module.exports = { DesktopDriver };
