import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const launcher = fileURLToPath(new URL("../scripts/start-detached.js", import.meta.url));
const rendererBuild = fileURLToPath(new URL("../scripts/renderer-build.js", import.meta.url));
const npmCommand = fileURLToPath(new URL("../scripts/npm-command.js", import.meta.url));
const { rendererBuildInvocation } = await import("../scripts/renderer-build.js");

function runLauncher(binaryExists, build = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-launch-test-"));
  try {
    fs.mkdirSync(path.join(root, "scripts"));
    fs.mkdirSync(path.join(root, "dist"));
    fs.mkdirSync(path.join(root, "node_modules", "electron"), { recursive: true });
    fs.copyFileSync(launcher, path.join(root, "scripts", "start-detached.js"));
    fs.copyFileSync(rendererBuild, path.join(root, "scripts", "renderer-build.js"));
    fs.copyFileSync(npmCommand, path.join(root, "scripts", "npm-command.js"));
    fs.writeFileSync(path.join(root, "scripts", "ensure-electron.js"), "");
    fs.writeFileSync(path.join(root, "dist", "index.html"), "");
    const binary = binaryExists && process.platform === "win32" ? process.execPath : path.join(root, "electron-fixture");
    fs.writeFileSync(path.join(root, "node_modules", "electron", "index.js"),
      `module.exports = ${JSON.stringify(binary)};`);
    if (binaryExists) {
      if (process.platform === "win32") {
        fs.writeFileSync(path.join(root, "index.js"), 'console.error("fixture startup failure"); process.exit(7);');
      } else {
        fs.writeFileSync(binary, '#!/bin/sh\necho "fixture startup failure" >&2\nexit 7\n', { mode: 0o755 });
      }
    }
    const state = path.join(root, "state");
    const env = { ...process.env, XDG_STATE_HOME: state, LOCALAPPDATA: state };
    const marker = path.join(root, "built");
    if (build) {
      const bin = path.join(root, "bin");
      fs.mkdirSync(bin);
      fs.writeFileSync(path.join(bin, "npm"), '#!/bin/sh\nprintf built > "$BUILD_MARKER"\n', { mode: 0o755 });
      fs.writeFileSync(path.join(bin, "npm.cmd"), '@echo off\r\necho built>"%BUILD_MARKER%"\r\nexit /b 0\r\n');
      const originalPath = process.env.PATH || process.env.Path || "";
      for (const key of Object.keys(env)) if (key.toLowerCase() === "path") delete env[key];
      env.PATH = bin + path.delimiter + originalPath;
      env.BUILD_MARKER = marker;
    }
    const result = spawnSync(process.execPath, [path.join(root, "scripts", "start-detached.js"), ...(build ? ["--build"] : [])], {
      encoding: "utf8", env,
    });
    const log = fs.readFileSync(path.join(state, "gizmo-desktop", "launch.log"), "utf8");
    return { result, log, built: fs.existsSync(marker) };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("launcher reports an immediate exit and saves stderr", () => {
  const { result, log } = runLauncher(true);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /exited during startup \(7\)/);
  assert.match(log, /fixture startup failure/);
});

test("launcher reports a missing Electron executable", () => {
  const { result } = runLauncher(false);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Could not launch Gizmo Desktop/);
});

test("renderer build uses the Windows command interpreter for npm scripts", () => {
  assert.deepEqual(rendererBuildInvocation("win32", { ComSpec: "cmd.exe" }), {
    command: "cmd.exe", args: ["/d", "/s", "/c", "npm.cmd run build:renderer"],
  });
  assert.deepEqual(rendererBuildInvocation("linux", {}), { command: "npm", args: ["run", "build:renderer"] });
});

test("launcher builds the renderer before starting when requested", () => {
  const { result, built } = runLauncher(true, true);
  assert.equal(built, true, result.stderr);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /exited during startup \(7\)/);
});
