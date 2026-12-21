/**
 * Cross-platform desktop control driver powered by OpenSky's MIT-licensed
 * Linux (GNOME Wayland portal / Hyprland / X11) and Windows/macOS (koffi Win32/Quartz)
 * native modules, with Electron desktopCapturer screen capture support.
 *
 * Full action repertoire: click, double/triple click, right click, drag,
 * scrollAt, fast/human multi-line writeText, keyboard shortcuts, openUrl,
 * openApp, and focusWindow.
 */

const os = require("node:os");
const { spawn, execFile } = require("node:child_process");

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
  constructor({ electronScreen, desktopCapturer, shell } = {}) {
    this.electronScreen = electronScreen || null;
    this.desktopCapturer = desktopCapturer || null;
    this.shell = shell || null;
    this.platform = process.platform;
    this._linuxDriver = null;
    this._nativeDriver = null;
    this._initPlatformDriver();
  }

  _initPlatformDriver() {
    if (this.platform === "linux") {
      try {
        const { linux } = require("./opensky/linux");
        this._linuxDriver = linux();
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
    };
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

  normToPx(xNorm, yNorm) {
    const { width, height } = this.getDisplaySize();
    const x = Math.round(Math.max(0, Math.min(1000, Number(xNorm) || 0)) * (width / 1000));
    const y = Math.round(Math.max(0, Math.min(1000, Number(yNorm) || 0)) * (height / 1000));
    return { x, y, width, height };
  }

  async captureScreen(signal) {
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

  async move(xNorm, yNorm, signal) {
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
    const pt = this.normToPx(xNorm, yNorm);
    if (this._linuxDriver) {
      await this._linuxDriver.move(pt, signal);
      await this._linuxDriver.click(pt, button, count, signal);
    } else if (this._nativeDriver) {
      this._nativeDriver.move(pt);
      this._nativeDriver.click(pt, button, count);
    } else {
      throw new Error(this._driverError || "Desktop driver unavailable on this platform");
    }
    return pt;
  }

  async drag(fromX, fromY, toX, toY, signal) {
    const p1 = this.normToPx(fromX, fromY);
    const p2 = this.normToPx(toX, toY);
    if (this.platform === "linux" && !process.env.WAYLAND_DISPLAY) {
      await new Promise((resolve, reject) => {
        execFile(
          "xdotool",
          [
            "mousemove",
            "--sync",
            String(p1.x),
            String(p1.y),
            "mousedown",
            "1",
            "mousemove",
            "--sync",
            String(p2.x),
            String(p2.y),
            "mouseup",
            "1",
          ],
          { timeout: 6000, signal },
          (err) => (err ? reject(err) : resolve()),
        );
      });
      return { from: p1, to: p2 };
    }
    // Generic stepped move fallback
    await this.move(fromX, fromY, signal);
    if (this._nativeDriver?.down && this._nativeDriver?.up) {
      this._nativeDriver.down(p1, "left");
      await sleep(80, signal);
      await this.move(toX, toY, signal);
      await sleep(60, signal);
      this._nativeDriver.up(p2, "left");
    } else {
      await this.click(fromX, fromY, "left", 1, signal);
      await sleep(100, signal);
      await this.move(toX, toY, signal);
    }
    return { from: p1, to: p2 };
  }

  async scroll(dy = -350, signal, at = null) {
    if (at && Number.isFinite(at.x) && Number.isFinite(at.y)) {
      await this.move(at.x, at.y, signal);
    }
    const amount = Number(dy) || -350;
    if (this._linuxDriver) {
      await this._linuxDriver.scroll(amount, signal);
    } else if (this._nativeDriver) {
      this._nativeDriver.scroll(amount);
    } else {
      throw new Error(this._driverError || "Desktop driver unavailable on this platform");
    }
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

  async focusWindow(titleQuery, signal) {
    const query = String(titleQuery || "").trim();
    if (!query) throw new Error("Window title is required");
    if (this.platform === "linux") {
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
      const safe = query.replace(/["'`$]/g, "");
      await new Promise((resolve) => {
        execFile(
          "powershell",
          [
            "-NoProfile",
            "-Command",
            `(New-Object -ComObject WScript.Shell).AppActivate('${safe}')`,
          ],
          { timeout: 4000, signal },
          () => resolve(),
        );
      });
      return { focused: safe };
    }
    return { focused: query };
  }

  async openUrl(url) {
    const parsed = new URL(String(url || "").startsWith("http") ? url : `https://${url}`);
    if (!["http:", "https:"].includes(parsed.protocol)) {
      throw new Error("Blocked non-HTTP URL");
    }
    if (this.shell) {
      await this.shell.openExternal(parsed.href);
    } else {
      const cmd = this.platform === "win32" ? "cmd" : "xdg-open";
      const args = this.platform === "win32" ? ["/c", "start", "", parsed.href] : [parsed.href];
      spawn(cmd, args, { detached: true, stdio: "ignore" }).unref();
    }
    return { opened: parsed.href };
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
