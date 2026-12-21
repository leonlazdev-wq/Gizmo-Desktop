/**
 * Cross-platform desktop control driver powered by OpenSky's MIT-licensed
 * Linux (GNOME Wayland portal / Hyprland / X11) and Windows/macOS (koffi Win32/Quartz)
 * native modules, with Electron desktopCapturer screen capture support.
 */

const os = require("node:os");
const { spawn } = require("node:child_process");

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
    // 1. Prefer Electron desktopCapturer (fast, works across Linux/Windows/macOS)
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
          const jpg = sources[0].thumbnail.toJPEG(78);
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

    // 2. Fallback: OpenSky Linux driver screenshot (GNOME Portal / grim / scrot)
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

  async scroll(dy = -300, signal) {
    const amount = Number(dy) || -300;
    if (this._linuxDriver) {
      await this._linuxDriver.scroll(amount, signal);
    } else if (this._nativeDriver) {
      this._nativeDriver.scroll(amount);
    } else {
      throw new Error(this._driverError || "Desktop driver unavailable on this platform");
    }
    return { dy: amount };
  }

  async type(text, signal) {
    const str = String(text || "");
    if (!str) return { typed: 0 };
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
    return { typed: str.length };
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
        // Fallback to start
      }
      spawn("cmd", ["/c", "start", "", name], { detached: true, stdio: "ignore" }).unref();
      return { opened: name };
    }
    if (this.platform === "linux") {
      // Safe unprivileged launch (no shell interpolation)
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
