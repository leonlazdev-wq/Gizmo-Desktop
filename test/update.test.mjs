import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const updater = fileURLToPath(new URL("../scripts/update.sh", import.meta.url));

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-update-test-"));
  const origin = path.join(root, "origin");
  const app = path.join(root, "app");
  const bin = path.join(root, "bin");
  const log = path.join(root, "calls");
  fs.mkdirSync(path.join(origin, "scripts"), { recursive: true });
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(origin, ".gitattributes"), "scripts/*.sh text eol=lf\n");
  fs.copyFileSync(updater, path.join(origin, "scripts", "update.sh"));
  for (const [name, content] of Object.entries({
    "install-shortcut.sh": 'echo shortcut >> "$CALL_LOG"\n',
    "launch.sh": 'echo launch >> "$CALL_LOG"\n',
    "ensure-electron.js": 'require("node:fs").appendFileSync(process.env.CALL_LOG, "ensure\\n");\n',
  })) fs.writeFileSync(path.join(origin, "scripts", name), content);
  fs.writeFileSync(path.join(bin, "npm"),
    '#!/usr/bin/env bash\necho "npm $*" >> "$CALL_LOG"\n' +
    'if [[ "$1" == test && "${FAIL_TESTS:-}" == 1 ]]; then exit 1; fi\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "node"),
    '#!/usr/bin/env bash\n' +
    'if [[ "${1:-}" == -p && "${2:-}" == *process.versions.node* ]]; then\n' +
    '  echo "${GIZMO_TEST_NODE_SUPPORTED:-true}"\n' +
    '  exit 0\n' +
    'fi\n' +
    `exec ${JSON.stringify(process.execPath)} "$@"\n`, { mode: 0o755 });
  const git = (cwd, ...args) => execFileSync("git", args, { cwd, stdio: "pipe" });
  git(origin, "init", "--initial-branch=main");
  git(origin, "add", ".");
  git(origin, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Initial");
  git(root, "clone", origin, app);
  fs.writeFileSync(path.join(origin, "version.txt"), "updated");
  git(origin, "add", ".");
  git(origin, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Update");
  return {
    app, log,
    run: (extra = {}) => spawnSync("bash", ["scripts/update.sh", "--launch"], {
      cwd: app, encoding: "utf8",
      env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, CALL_LOG: log, ...extra },
    }),
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

test("updater fast-forwards, verifies, builds and launches", { skip: process.platform === "win32" }, () => {
  const f = fixture();
  try {
    const result = f.run();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.readFileSync(path.join(f.app, "version.txt"), "utf8"), "updated");
    assert.deepEqual(fs.readFileSync(f.log, "utf8").trim().split("\n"), [
      "npm ci --no-audit --no-fund", "ensure", "npm test", "npm run build:renderer", "shortcut", "launch",
    ]);
  } finally {
    f.cleanup();
  }
});

test("updater stops before building or launching when tests fail", { skip: process.platform === "win32" }, () => {
  const f = fixture();
  try {
    const result = f.run({ FAIL_TESTS: "1" });
    assert.notEqual(result.status, 0);
    assert.deepEqual(fs.readFileSync(f.log, "utf8").trim().split("\n"), [
      "npm ci --no-audit --no-fund", "ensure", "npm test",
    ]);
  } finally {
    f.cleanup();
  }
});

test("updater stops before changing files when Node is older than 22.22.2", { skip: process.platform === "win32" }, () => {
  const f = fixture();
  try {
    const result = f.run({ GIZMO_TEST_NODE_SUPPORTED: "false" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /requires Node\.js 22\.22\.2 or newer/);
    assert.equal(fs.existsSync(f.log), false);
  } finally {
    f.cleanup();
  }
});
