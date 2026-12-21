import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const launcher = fileURLToPath(new URL("../scripts/start-detached.js", import.meta.url));

function runLauncher(binaryExists) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-launch-test-"));
  try {
    fs.mkdirSync(path.join(root, "scripts"));
    fs.mkdirSync(path.join(root, "dist"));
    fs.mkdirSync(path.join(root, "node_modules", "electron"), { recursive: true });
    fs.copyFileSync(launcher, path.join(root, "scripts", "start-detached.js"));
    fs.writeFileSync(path.join(root, "scripts", "ensure-electron.js"), "");
    fs.writeFileSync(path.join(root, "dist", "index.html"), "");
    const binary = path.join(root, "electron-fixture");
    fs.writeFileSync(path.join(root, "node_modules", "electron", "index.js"),
      `module.exports = ${JSON.stringify(binary)};`);
    if (binaryExists) {
      fs.writeFileSync(binary, '#!/bin/sh\necho "fixture startup failure" >&2\nexit 7\n', { mode: 0o755 });
    }
    const state = path.join(root, "state");
    const result = spawnSync(process.execPath, [path.join(root, "scripts", "start-detached.js")], {
      encoding: "utf8", env: { ...process.env, XDG_STATE_HOME: state },
    });
    const log = fs.readFileSync(path.join(state, "gizmo-desktop", "launch.log"), "utf8");
    return { result, log };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("launcher reports an immediate exit and saves stderr", { skip: process.platform === "win32" }, () => {
  const { result, log } = runLauncher(true);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /exited during startup \(7\)/);
  assert.match(log, /fixture startup failure/);
});

test("launcher reports a missing Electron executable", { skip: process.platform === "win32" }, () => {
  const { result } = runLauncher(false);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Could not launch Gizmo Desktop/);
});
