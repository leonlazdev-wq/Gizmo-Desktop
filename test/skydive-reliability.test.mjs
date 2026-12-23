import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const secrets = require("../electron/secrets-store.js");

test("screen text OCR groups words into normalized click targets", () => {
  const { parseTesseractTsv, findScreenTextTarget } = require("../electron/skydive/screen-targeting.js");
  const tsv = [
    "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
    "5\t1\t1\t1\t1\t1\t100\t200\t45\t30\t93\tSave",
    "5\t1\t1\t1\t1\t2\t150\t200\t55\t30\t89\tchanges",
    "5\t1\t1\t2\t1\t1\t700\t200\t50\t30\t99\tSave",
  ].join("\n");
  const targets = parseTesseractTsv(tsv, 1000, 500);
  assert.equal(targets.length, 2);
  assert.equal(targets[0].text, "Save changes");
  assert.deepEqual([targets[0].x, targets[0].y], [153, 430]);
  assert.equal(findScreenTextTarget(targets, "save", 710, 460).text, "Save");
  assert.equal(findScreenTextTarget(targets, "save changes").text, "Save changes");
  assert.equal(findScreenTextTarget(targets, "cancel"), null);
  assert.equal(findScreenTextTarget([{ text: "Open", x: 100, y: 100 }, { text: "Open", x: 900, y: 900 }], "Open"), null);
  assert.equal(findScreenTextTarget([{ text: "Open", x: 100, y: 100 }, { text: "Open", x: 900, y: 900 }], "Open", 880, 880).x, 900);
});

test("Skydive OCR runs from the bundled offline worker and reuses it across screenshots", async () => {
  const { DesktopDriver } = require("../electron/skydive/desktop-driver.js");
  const calls = [];
  let terminations = 0;
  const tsv = [
    "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
    "5\t1\t1\t1\t1\t1\t350\t190\t120\t40\t96\tSave",
  ].join("\n");
  const driver = new DesktopDriver({
    bundledOcr: {
      workerPath: "/bundled/worker.js",
      langPath: "/bundled/lang",
      createWorker: async (language, mode, options) => {
        calls.push({ language, mode, options });
        return {
          recognize: async (image, _recognizeOptions, output) => {
            assert.ok(Buffer.isBuffer(image));
            assert.deepEqual(output, { tsv: true });
            return { data: { tsv } };
          },
          terminate: async () => { terminations++; },
        };
      },
    },
  });
  driver._tesseractPath = "";
  const shot = { dataUrl: "data:image/png;base64,AA==", width: 1000, height: 500 };

  const first = await driver.readScreenText(shot);
  const second = await driver.readScreenText(shot);
  driver.close();
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(driver.getCapabilities().screenTextReading, true);
  assert.equal(first.targets[0].text, "Save");
  assert.equal(second.targets[0].text, "Save");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].language, "eng");
  assert.equal(calls[0].options.langPath, "/bundled/lang");
  assert.equal(calls[0].options.cacheMethod, "none");
  assert.equal(terminations, 1);
});

test("Skydive includes OCR labels in the prompt and can click a visible text target", async () => {
  const { SkydiveEngine, parseSkydiveAction } = require("../electron/skydive/engine.js");
  const clicks = [];
  const events = [];
  let modelCalls = 0;
  const parsedTextClick = parseSkydiveAction(JSON.stringify({ action: "click_text", target_text: "Save" }));
  assert.equal(parsedTextClick.target_text, "Save");
  assert.equal(parsedTextClick.has_position_hint, false);
  const engine = new SkydiveEngine({
    driver: {
      getCapabilities: () => ({ platform: "linux", driverReady: true, screenTextReading: true }),
      captureScreen: async () => ({ dataUrl: "fixture", width: 1000, height: 600 }),
      readScreenText: async () => ({ available: true, targets: [{ text: "Save", normalized: "save", x: 760, y: 120, confidence: 95 }] }),
      clickText: async (target, x, y) => {
        clicks.push({ target, x, y });
        return { text: target, x: 760, y: 120 };
      },
    },
    emitEvent: (event) => events.push(event),
    isHudOpen: () => true,
    chatCompletionFn: async ({ messages }) => {
      modelCalls++;
      assert.match(messages.find((message) => message.role === "user").content, /Save @ \(760, 120\)/);
      return modelCalls === 1
        ? JSON.stringify({ action: "click_text", target_text: "Save", x: 760, y: 120, caption: "Saving changes" })
        : JSON.stringify({ action: "finish", text: "Saved the changes." });
    },
  });

  await engine.run({
    goal: "Click Save",
    settings: { activeProvider: "llama", activeModel: "qwen-local", skydive: { autoMinimize: false, approvalPolicy: "auto" } },
  });

  assert.deepEqual(clicks, [{ target: "Save", x: 760, y: 120 }]);
  assert.ok(events.some((event) => event.type === "action_done" && /Clicked visible text/.test(event.outcome)));
  assert.ok(events.some((event) => event.type === "completed" && event.summary === "Saved the changes."));
});

test("Skydive uses one unified action, guide, and drawing mode", () => {
  const { resolveSkydiveMode } = require("../electron/skydive/execution-mode.js");
  assert.equal(resolveSkydiveMode("Show me where the video pause button is", "act"), "act");
  assert.equal(resolveSkydiveMode("Visa var pausknappen finns", "act"), "act");
  assert.equal(resolveSkydiveMode("Circle the pause button", "act"), "act");
  assert.equal(resolveSkydiveMode("Rita en pil till knappen", "act"), "act");
  assert.equal(resolveSkydiveMode("Pause the video", "guide"), "act");
  assert.equal(resolveSkydiveMode("Please guide me to the settings", "draw", true), "act");
  assert.equal(resolveSkydiveMode("Draw an arrow to the pause button", "guide", true), "act");
  assert.equal(resolveSkydiveMode("Klicka på pausknappen", "guide", true), "act");
  assert.equal(resolveSkydiveMode("Circle the button", "guide", true), "act");
});

test("Skydive executes drawing and desktop actions through the same mode", async () => {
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

test("clear website commands open a browser tab without screenshot or model round trips", async () => {
  const { SkydiveEngine, resolveDirectWebsiteOpen } = require("../electron/skydive/engine.js");
  const events = [];
  const overlay = [];
  const opened = [];
  let captures = 0;
  let modelCalls = 0;
  assert.deepEqual(resolveDirectWebsiteOpen("Hey Gizmo, could you open Snapchat in a new tab?"), {
    url: "https://web.snapchat.com",
    label: "Snapchat",
  });
  assert.equal(resolveDirectWebsiteOpen("Open github/leonlazdev-wq")?.url, "https://github.com/leonlazdev-wq");
  assert.equal(resolveDirectWebsiteOpen("Open Chrome"), null);
  assert.equal(resolveDirectWebsiteOpen("Go to https://example.net/docs" )?.url, "https://example.net/docs");

  const engine = new SkydiveEngine({
    driver: {
      getCapabilities: () => ({ platform: "linux", driverReady: true }),
      captureScreen: async () => { captures++; throw new Error("Fast website open should skip screenshots"); },
      openUrl: async (url) => opened.push(url),
    },
    emitEvent: (event) => events.push(event),
    sendOverlay: (command) => overlay.push(command),
    chatCompletionFn: async () => { modelCalls++; return "unexpected"; },
  });
  const result = await engine.run({
    goal: "Hey Gizmo, could you open Snapchat in a new tab?",
    settings: { activeProvider: "llama", activeModel: "qwen-local", skydive: { autoMinimize: false } },
  });

  assert.equal(result.ok, true);
  assert.deepEqual(opened, ["https://web.snapchat.com"]);
  assert.equal(captures, 0);
  assert.equal(modelCalls, 0);
  assert.ok(events.some((event) => event.type === "completed" && /Snapchat/.test(event.summary)));
  assert.ok(overlay.some((command) => command.type === "chat_message" && command.role === "user"));
  assert.ok(overlay.some((command) => command.type === "chat_message" && command.role === "assistant"));
});

test("common web searches go straight to results without a vision model round trip", async () => {
  const { SkydiveEngine, resolveDirectWebSearch } = require("../electron/skydive/engine.js");
  const opened = [];
  let captures = 0;
  let modelCalls = 0;
  assert.deepEqual(resolveDirectWebSearch("Hey Gizmo, search the web for hiking camera reviews"), {
    query: "hiking camera reviews",
    url: "https://www.google.com/search?q=hiking%20camera%20reviews",
  });
  const engine = new SkydiveEngine({
    driver: {
      getCapabilities: () => ({ platform: "linux", driverReady: true }),
      captureScreen: async () => { captures++; throw new Error("Search should skip screen capture"); },
      openUrl: async (url) => opened.push(url),
    },
    emitEvent: () => {},
    chatCompletionFn: async () => { modelCalls++; return "unexpected"; },
  });
  const result = await engine.run({
    goal: "Search for hiking camera reviews",
    settings: { activeProvider: "llama", activeModel: "qwen-local", skydive: { autoMinimize: false } },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(opened, ["https://www.google.com/search?q=hiking%20camera%20reviews"]);
  assert.equal(captures, 0);
  assert.equal(modelCalls, 0);
});

test("direct browser navigation commands use a fast keyboard action", async () => {
  const { SkydiveEngine, resolveDirectBrowserAction } = require("../electron/skydive/engine.js");
  const actions = [];
  let captures = 0;
  let modelCalls = 0;
  assert.equal(resolveDirectBrowserAction("Please go back"), "browser_back");
  assert.equal(resolveDirectBrowserAction("Refresh the current page"), "browser_reload");
  const engine = new SkydiveEngine({
    driver: {
      getCapabilities: () => ({ platform: "linux", driverReady: true }),
      captureScreen: async () => { captures++; throw new Error("Navigation should skip screen capture"); },
      browserAction: async (action) => actions.push(action),
    },
    emitEvent: () => {},
    chatCompletionFn: async () => { modelCalls++; return "unexpected"; },
  });
  const result = await engine.run({
    goal: "Go back",
    settings: { activeProvider: "llama", activeModel: "qwen-local", skydive: { autoMinimize: false } },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(actions, ["browser_back"]);
  assert.equal(captures, 0);
  assert.equal(modelCalls, 0);
});

test("Skydive search_web opens an encoded search URL and continues its task loop", async () => {
  const { SkydiveEngine } = require("../electron/skydive/engine.js");
  const opened = [];
  const events = [];
  let step = 0;
  const engine = new SkydiveEngine({
    driver: {
      getCapabilities: () => ({ platform: "linux", driverReady: true }),
      captureScreen: async () => ({ dataUrl: "fixture", width: 800, height: 500 }),
      openUrl: async (url) => opened.push(url),
    },
    emitEvent: (event) => events.push(event),
    isHudOpen: () => true,
    chatCompletionFn: async () => step++ === 0
      ? JSON.stringify({ action: "search_web", query: "best camera for hiking", caption: "Searching the web" })
      : JSON.stringify({ action: "finish", text: "I found the search results." }),
  });

  await engine.run({
    goal: "Find the best camera for hiking",
    settings: { activeProvider: "llama", activeModel: "qwen-local", skydive: { autoMinimize: false, showOverlay: false, approvalPolicy: "auto" } },
  });

  assert.deepEqual(opened, ["https://www.google.com/search?q=best%20camera%20for%20hiking"]);
  assert.ok(events.some((event) => event.type === "completed" && event.summary === "I found the search results."));
});

test("Skydive repairs an initial plain-text promise into a real first desktop action", async () => {
  const { SkydiveEngine, parseSkydiveAction } = require("../electron/skydive/engine.js");
  const events = [];
  const overlay = [];
  const clicks = [];
  let modelCalls = 0;
  assert.equal(parseSkydiveAction("I will click the settings button now.").action, "invalid");

  const engine = new SkydiveEngine({
    driver: {
      getCapabilities: () => ({ platform: "linux", driverReady: true }),
      captureScreen: async () => ({ dataUrl: "fixture", width: 1000, height: 600 }),
      click: async (x, y) => clicks.push([x, y]),
    },
    emitEvent: (event) => events.push(event),
    sendOverlay: (command) => overlay.push(command),
    isHudOpen: () => true,
    chatCompletionFn: async ({ messages }) => {
      modelCalls++;
      if (modelCalls === 1) return "I will click the settings button now.";
      if (modelCalls === 2) {
        assert.match(messages.at(-1).content, /Return exactly one valid JSON desktop action/);
        return JSON.stringify({ action: "click", x: 620, y: 80, thought: "The settings icon is visible in the top-right corner.", caption: "Opening settings" });
      }
      return JSON.stringify({ action: "finish", text: "Opened settings." });
    },
  });

  await engine.run({
    goal: "Click the settings button",
    settings: { activeProvider: "llama", activeModel: "qwen-local", skydive: { autoMinimize: false, approvalPolicy: "auto" } },
  });

  assert.deepEqual(clicks, [[620, 80]]);
  assert.equal(modelCalls, 3);
  assert.ok(events.some((event) => event.type === "completed" && event.summary === "Opened settings."));
  assert.ok(overlay.some((command) => command.type === "chat_message" && /Opening settings/.test(command.text)));
  assert.ok(overlay.some((command) => command.type === "chat_message" && /I see: The settings icon is visible/.test(command.text)));
});

test("Skydive exposes action failures and will not mark an unrecovered failure successful", async () => {
  const { SkydiveEngine } = require("../electron/skydive/engine.js");
  const events = [];
  const overlay = [];
  let modelCalls = 0;
  const engine = new SkydiveEngine({
    driver: {
      getCapabilities: () => ({ platform: "linux", driverReady: true }),
      captureScreen: async () => ({ dataUrl: "fixture", width: 900, height: 600 }),
      click: async () => { throw new Error("Input portal is unavailable"); },
    },
    emitEvent: (event) => events.push(event),
    sendOverlay: (command) => overlay.push(command),
    isHudOpen: () => true,
    chatCompletionFn: async ({ messages }) => {
      modelCalls++;
      if (modelCalls === 1) return JSON.stringify({ action: "click", x: 400, y: 300, caption: "Open settings" });
      if (modelCalls === 2) return JSON.stringify({ action: "finish", text: "I opened settings successfully." });
      assert.match(messages.at(-1).content, /previous desktop action failed/);
      return JSON.stringify({ action: "finish", text: "I could not complete that click because the input portal is unavailable." });
    },
  });
  await engine.run({
    goal: "Open settings",
    settings: { activeProvider: "llama", activeModel: "qwen-local", skydive: { autoMinimize: false } },
  });
  assert.equal(modelCalls, 3);
  assert.ok(events.some((event) => event.type === "error" && /input portal is unavailable/i.test(event.error)));
  assert.equal(events.some((event) => event.type === "completed" && /successfully/i.test(event.summary)), false);
  assert.ok(overlay.some((command) => command.type === "chat_message" && /action failed/i.test(command.text)));
});

test("Skydive command bars no longer expose separate Act, Guide, or Draw modes", () => {
  const hud = fs.readFileSync(new URL("../electron/skydive-hud.html", import.meta.url), "utf8");
  const panel = fs.readFileSync(new URL("../src/components/SkydivePanel.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(hud, /mode-chip|data-mode="(?:act|guide|draw)"/);
  assert.doesNotMatch(panel, /EXEC_MODES|Execution Mode Selector/);
  assert.match(panel, /One Skydive mode: Gizmo can look, guide, draw, and act/);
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
  const { attachHudPersistence, getHudTopCenterBounds } = require("../electron/skydive/hud-window-state.js");
  assert.deepEqual(getHudTopCenterBounds({ workArea: { x: 1920, y: 30, width: 2560, height: 1400 } }, 700, 170), {
    x: 2850, y: 42, width: 700, height: 170,
  });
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
  assert.ok(calls.some((call) => Array.isArray(call) && call[0] === "top" && call[2] === "screen-saver"));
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
  assert.ok(packageJson.build.asarUnpack.includes("node_modules/tesseract.js/**"));
  assert.ok(packageJson.build.asarUnpack.includes("node_modules/tesseract.js-core/**"));
  assert.ok(packageJson.build.asarUnpack.includes("node_modules/@tesseract.js-data/eng/**"));
  const workflow = fs.readFileSync(path.join(process.cwd(), ".github/workflows/release.yml"), "utf8");
  assert.match(workflow, /release\/\*\.AppImage/);
  assert.match(workflow, /release\/\*\.exe/);
});

