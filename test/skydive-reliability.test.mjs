import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const secrets = require("../electron/secrets-store.js");

test("Skydive infers act, guide, and draw from clear spoken intent even after a mode chip choice", () => {
  const { resolveSkydiveMode } = require("../electron/skydive/execution-mode.js");
  assert.equal(resolveSkydiveMode("Show me where the video pause button is", "act"), "guide");
  assert.equal(resolveSkydiveMode("Visa var pausknappen finns", "act"), "guide");
  assert.equal(resolveSkydiveMode("Circle the pause button", "act"), "draw");
  assert.equal(resolveSkydiveMode("Rita en pil till knappen", "act"), "draw");
  assert.equal(resolveSkydiveMode("Pause the video", "guide"), "act");
  assert.equal(resolveSkydiveMode("Please guide me to the settings", "draw", true), "guide");
  assert.equal(resolveSkydiveMode("Draw an arrow to the pause button", "guide", true), "draw");
  assert.equal(resolveSkydiveMode("Klicka på pausknappen", "guide", true), "act");
  assert.equal(resolveSkydiveMode("Circle the button", "guide", true), "draw");
});

test("Skydive resolves a spoken action to Act even when Guide was selected", async () => {
  const { SkydiveEngine } = require("../electron/skydive/engine.js");
  const events = [];
  const clicks = [];
  let response = 0;
  const engine = new SkydiveEngine({
    driver: {
      getCapabilities: () => ({ platform: "linux", driverReady: true }),
      captureScreen: async () => ({ dataUrl: "data:image/png;base64,AA==", width: 1000, height: 600 }),
      click: async (x, y) => clicks.push([x, y]),
    },
    emitEvent: (event) => events.push(event),
    isHudOpen: () => true,
    chatCompletionFn: async () => response++ === 0
      ? JSON.stringify({ action: "click", x: 500, y: 450, caption: "Pause video" })
      : JSON.stringify({ action: "finish", text: "Paused the video." }),
  });

  await engine.run({
    goal: "Pause the video",
    executionMode: "guide",
    settings: { activeProvider: "gizmo", activeModel: "fixture", skydive: { autoMinimize: false, showOverlay: false, approvalPolicy: "auto" } },
  });

  assert.equal(events.find((event) => event.type === "started").executionMode, "act");
  assert.deepEqual(clicks, [[500, 450]]);
  assert.ok(events.some((event) => event.type === "completed" && event.summary === "Paused the video."));
});

test("portal restore tokens are encrypted in the secrets vault and can be cleared", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-portal-token-"));
  try {
    const { createPortalTokenStore } = require("../electron/skydive/portal-token.js");
    const tokenStore = createPortalTokenStore({ baseDir: dir, ...secrets });
    tokenStore.save("private-portal-restore-token");
    assert.equal(tokenStore.load(), "private-portal-restore-token");
    const vault = fs.readFileSync(path.join(dir, "secrets.enc"), "utf8");
    assert.equal(vault.includes("private-portal-restore-token"), false);
    tokenStore.clear();
    assert.equal(tokenStore.load(), "");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the Wayland input driver receives the saved portal restore-token store", () => {
  const { linux } = require("../electron/skydive/opensky/linux.js");
  const token = { load: () => "saved", save() {}, clear() {} };
  const driver = linux({ WAYLAND_DISPLAY: "wayland-0", XDG_CURRENT_DESKTOP: "KDE" }, undefined, {
    portal: { token },
  });
  assert.equal(driver.gnome, true);
  assert.equal(driver.portal.token, token);
  driver.close();
});

test("HUD remains above other windows and recovers from compositor hide or minimize", async () => {
  const { attachHudPersistence } = require("../electron/skydive/hud-window-state.js");
  const hud = new EventEmitter();
  const calls = [];
  const timers = [];
  let visible = true;
  let shownInactive = 0;
  let destroyed = false;
  const current = hud;
  hud.isDestroyed = () => destroyed;
  hud.isVisible = () => visible;
  hud.showInactive = () => { calls.push("showInactive"); shownInactive++; visible = true; };
  hud.setAlwaysOnTop = (...args) => calls.push(["top", ...args]);
  hud.setVisibleOnAllWorkspaces = (...args) => calls.push(["workspaces", ...args]);
  const detach = attachHudPersistence(hud, {
    isCurrent: () => current === hud,
    schedule: (callback) => { timers.push(callback); return timers.length; },
  });

  visible = false;
  hud.emit("hide");
  timers.shift()();
  assert.equal(visible, true);
  const shownBeforeBlur = shownInactive;
  hud.emit("blur");
  timers.shift()();
  assert.equal(shownInactive, shownBeforeBlur + 1);
  const minimize = { prevented: false, preventDefault() { this.prevented = true; } };
  visible = false;
  hud.emit("minimize", minimize);
  timers.shift()();
  assert.equal(minimize.prevented, true);
  assert.equal(visible, true);
  assert.ok(calls.some((call) => Array.isArray(call) && call[0] === "top" && call[1] === true));
  assert.ok(calls.some((call) => Array.isArray(call) && call[0] === "workspaces" && call[1] === true));
  detach();
  destroyed = true;
});

test("the Wayland portal stays open after use until Gizmo Desktop exits", () => {
  const { Portal } = require("../electron/skydive/opensky/gnome.js");
  const portal = new Portal({ keepAlive: true, silent: 10 });
  portal.rest();
  assert.equal(portal.timer, null);
  portal.close();
});

test("portal screenshot coordinates map to the selected monitor's logical desktop position", () => {
  const { screenCoordinates } = require("../electron/skydive/screen-coordinates.js");
  const coords = screenCoordinates({ x: -1920, y: 120, width: 1920, height: 1080 });
  assert.deepEqual(coords(500, 500), { x: -960, y: 660, width: 1920, height: 1080 });
  assert.deepEqual(coords(1000, 1000), { x: -1, y: 1199, width: 1920, height: 1080 });
});

test("Wayland portal frames are encoded from their selected screen pixels", () => {
  const { portalFrameDataUrl } = require("../electron/skydive/screen-coordinates.js");
  let received;
  const dataUrl = portalFrameDataUrl({ width: 3, height: 2, format: "BGRA", image: Buffer.alloc(24, 7) }, {
    createFromBitmap: (bytes, options) => {
      received = { bytes, options };
      return { toPNG: () => Buffer.from("png") };
    },
  });
  assert.equal(dataUrl, "data:image/png;base64,cG5n");
  assert.equal(received.bytes.length, 24);
  assert.deepEqual(received.options, { width: 3, height: 2, scaleFactor: 1 });
});

test("desktop vision and clicks share portal monitor geometry and HUD clicks pass through", async () => {
  const { DesktopDriver } = require("../electron/skydive/desktop-driver.js");
  const events = [];
  const nativeImage = {
    createFromBitmap: (_pixels, { width, height }) => ({
      toPNG: () => Buffer.from(`${width}x${height}`),
    }),
  };
  const driver = new DesktopDriver({ nativeImage, setHudPointerPassthrough: (ignore) => events.push(`passthrough:${ignore}`) });
  const clicks = [];
  const portalEvents = [];
  driver.platform = "linux";
  driver._linuxDriver = {
    gnome: true,
    open: async () => portalEvents.push("open"),
    monitor: async () => {
      portalEvents.push("monitor");
      return { positioned: true, x: -1280, y: 120, width: 1280, height: 720 };
    },
    screenshot: async () => {
      portalEvents.push("screenshot");
      return { width: 2560, height: 1440, format: "BGRA", image: Buffer.alloc(2560 * 1440 * 4) };
    },
    move: async (point) => clicks.push(["move", point]),
    click: async (point) => clicks.push(["click", point]),
  };
  const shot = await driver.captureScreen();
  assert.equal(shot.width, 2560);
  assert.match(shot.dataUrl, /^data:image\/png;base64,/);
  const point = await driver.click(500, 500);
  assert.equal(point.x, -640);
  assert.equal(point.y, 480);
  assert.deepEqual(events, ["passthrough:true", "passthrough:false"]);
  assert.deepEqual(portalEvents, ["open", "monitor", "screenshot", "open"]);
  assert.deepEqual(clicks.map((entry) => entry[0]), ["move", "click"]);
});

test("Wayland drags hold the portal button through movement and always release it", async () => {
  const { DesktopDriver } = require("../electron/skydive/desktop-driver.js");
  const events = [];
  const actions = [];
  const driver = new DesktopDriver({ setHudPointerPassthrough: (ignore) => events.push(ignore) });
  driver.platform = "linux";
  driver._linuxDriver = {
    gnome: true,
    move: async (point) => actions.push(["move", point.x, point.y]),
    down: async (point) => actions.push(["down", point.x, point.y]),
    up: async (point) => actions.push(["up", point.x, point.y]),
  };
  await driver.drag(100, 100, 400, 450);
  assert.deepEqual(actions.map((action) => action[0]), ["move", "down", "move", "up"]);
  assert.deepEqual(events, [true, false]);
});

test("desktop installer output is separate from renderer files to prevent recursive repackaging", () => {
  const packageJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"));
  assert.equal(packageJson.build.directories.output, "release");
  const workflow = fs.readFileSync(path.join(process.cwd(), ".github/workflows/release.yml"), "utf8");
  assert.match(workflow, /release\/\*\.AppImage/);
  assert.match(workflow, /release\/\*\.exe/);
});

