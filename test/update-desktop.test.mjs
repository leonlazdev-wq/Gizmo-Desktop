import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scripts = fileURLToPath(new URL("../scripts/", import.meta.url));

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-desktop-update-"));
  const origin = path.join(root, "origin");
  const app = path.join(root, "app");
  const bin = path.join(root, "bin");
  const log = path.join(root, "calls");
  fs.mkdirSync(path.join(origin, "scripts"), { recursive: true });
  fs.mkdirSync(bin);
  for (const name of ["update-desktop.js", "npm-command.js"]) {
    fs.copyFileSync(path.join(scripts, name), path.join(origin, "scripts", name));
  }
  for (const [name, text] of Object.entries({
    "ensure-electron.js": 'require("node:fs").appendFileSync(process.env.CALL_LOG, "ensure\\n");',
    "start-detached.js": 'require("node:fs").appendFileSync(process.env.CALL_LOG, "launch\\n");',
  })) fs.writeFileSync(path.join(origin, "scripts", name), text);
  fs.writeFileSync(path.join(bin, "npm"),
    '#!/bin/sh\nprintf "npm %s\\n" "$*" >> "$CALL_LOG"\n' +
    'if [ "$1" = test ] && [ "${FAIL_TESTS:-}" = 1 ]; then exit 1; fi\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "npm.cmd"),
    '@echo off\r\necho npm %*>>"%CALL_LOG%"\r\n' +
    'if "%1"=="test" if "%FAIL_TESTS%"=="1" exit /b 1\r\nexit /b 0\r\n');
  const git = (cwd, ...args) => execFileSync("git", args, { cwd, stdio: "pipe" });
  git(origin, "init", "--initial-branch=main");
  git(origin, "add", ".");
  git(origin, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Initial");
  git(root, "clone", origin, app);
  fs.writeFileSync(path.join(origin, "version.txt"), "updated");
  git(origin, "add", ".");
  git(origin, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Update");
  const env = { ...process.env, CALL_LOG: log };
  const originalPath = process.env.PATH || process.env.Path || "";
  for (const key of Object.keys(env)) if (key.toLowerCase() === "path") delete env[key];
  env.PATH = bin + path.delimiter + originalPath;
  return {
    app, log, git,
    run: (extra = {}) => spawnSync(process.execPath, ["scripts/update-desktop.js", "--launch"], {
      cwd: app, encoding: "utf8", env: { ...env, ...extra },
    }),
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

test("desktop updater pulls, verifies, builds and launches", () => {
  const f = fixture();
  try {
    const result = f.run();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.readFileSync(path.join(f.app, "version.txt"), "utf8"), "updated");
    assert.deepEqual(fs.readFileSync(f.log, "utf8").trim().split(/\r?\n/), [
      "npm ci --no-audit --no-fund", "ensure", "npm test", "npm run build:renderer", "launch",
    ]);
  } finally { f.cleanup(); }
});

test("desktop updater stops before build and launch when tests fail", () => {
  const f = fixture();
  try {
    const result = f.run({ FAIL_TESTS: "1" });
    assert.notEqual(result.status, 0);
    assert.deepEqual(fs.readFileSync(f.log, "utf8").trim().split(/\r?\n/), [
      "npm ci --no-audit --no-fund", "ensure", "npm test",
    ]);
  } finally { f.cleanup(); }
});

test("desktop updater leaves other branches untouched", () => {
  const f = fixture();
  try {
    f.git(f.app, "checkout", "-b", "feature");
    const result = f.run();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /main branch/);
    assert.equal(fs.existsSync(f.log), false);
    assert.equal(fs.existsSync(path.join(f.app, "version.txt")), false);
  } finally { f.cleanup(); }
});
