import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";

const require = createRequire(import.meta.url);
const { GIZMO_WEB_PARTITION, parseSafeWebUrl, isAllowedPopupUrl, createGizmoWebWindow } = require("../electron/gizmo-web-window");

class FakeContents extends EventEmitter {
  setWindowOpenHandler(handler) { this.windowOpenHandler = handler; }
  getURL() { return this.url || ""; }
}

class FakeWindow extends EventEmitter {
  constructor(options) {
    super();
    this.options = options;
    this.webContents = new FakeContents();
    this.destroyed = false;
  }
  async loadURL(url) { this.webContents.url = url; }
  show() { this.shown = true; }
  focus() { this.focused = true; }
  close() { this.destroyed = true; this.emit("closed"); }
  isDestroyed() { return this.destroyed; }
}

function fixture() {
  const windows = [];
  const session = {
    setPermissionRequestHandler(handler) { this.requestHandler = handler; },
    setPermissionCheckHandler(handler) { this.checkHandler = handler; },
  };
  const controller = createGizmoWebWindow({
    BrowserWindow: class extends FakeWindow { constructor(options) { super(options); windows.push(this); } },
    fromPartition(partition) { session.partition = partition; return session; },
  });
  return { controller, windows, session };
}

test("Gizmo Web App accepts HTTPS and local loopback only", () => {
  assert.equal(parseSafeWebUrl("https://gizmo-ai.com/login").href, "https://gizmo-ai.com/login");
  assert.equal(parseSafeWebUrl("http://127.0.0.1:5000" ).hostname, "127.0.0.1");
  for (const value of ["http://gizmo-ai.com", "file:///etc/passwd", "javascript:alert(1)", "https://user:pass@gizmo-ai.com"]) {
    assert.equal(parseSafeWebUrl(value), null, value);
  }
  assert.equal(isAllowedPopupUrl("about:blank"), true);
  assert.equal(isAllowedPopupUrl("javascript:alert(1)"), false);
});

test("web window reuses a persistent secure session and focus action", async () => {
  const f = fixture();
  assert.deepEqual(await f.controller.open("https://gizmo-ai.com"), { ok: true, reused: false });
  assert.equal(f.session.partition, GIZMO_WEB_PARTITION);
  assert.equal(f.windows.length, 1);
  assert.equal(f.windows[0].options.webPreferences.session, f.session);
  assert.equal(f.windows[0].options.webPreferences.nodeIntegration, false);
  assert.equal(f.windows[0].options.webPreferences.contextIsolation, true);
  assert.equal(f.windows[0].options.webPreferences.sandbox, true);
  assert.deepEqual(await f.controller.open("https://gizmo-ai.com"), { ok: true, reused: true });
  assert.equal(f.windows.length, 1);
  assert.equal(f.windows[0].focused, true);
});

test("OAuth popup remains in the same secure partition and unsafe schemes are denied", async () => {
  const f = fixture();
  await f.controller.open("https://gizmo-ai.com");
  const popup = f.windows[0].webContents.windowOpenHandler({ url: "https://accounts.google.com/o/oauth2/auth" });
  assert.equal(popup.action, "allow");
  assert.equal(popup.overrideBrowserWindowOptions.webPreferences.session, f.session);
  assert.equal(popup.overrideBrowserWindowOptions.webPreferences.nodeIntegration, false);
  assert.equal(f.windows[0].webContents.windowOpenHandler({ url: "about:blank" }).action, "allow");
  assert.equal(f.windows[0].webContents.windowOpenHandler({ url: "file:///etc/passwd" }).action, "deny");
});

test("remote web permissions stay scoped to the currently opened Gizmo origin", async () => {
  const f = fixture();
  await f.controller.open("https://gizmo-ai.com");
  const decide = (url, permission) => new Promise((resolve) =>
    f.session.requestHandler({}, permission, resolve, { requestingUrl: url }));
  assert.equal(await decide("https://gizmo-ai.com/chat", "media"), true);
  assert.equal(await decide("https://accounts.google.com", "media"), false);
  assert.equal(await decide("https://gizmo-ai.com", "geolocation"), false);
  assert.equal(f.session.checkHandler({}, "display-capture", "https://gizmo-ai.com"), true);
});
