import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { tasks } = require("../evals/coding-tasks");
const cli = fileURLToPath(new URL("../evals/coding-eval.js", import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", timeout: 60000 });

test("scripted coding evaluation exercises the actual tools and independent graders", () => {
  const result = run("--demo");
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const report = JSON.parse(result.stdout);
  assert.equal(report.mode, "demo");
  assert.deepEqual(report.summary, { passed: tasks.length, total: tasks.length });
  assert.ok(report.tasks.every((task) => task.toolCalls > 0));
  assert.ok(report.tasks.find((task) => task.id === "display-name-refactor").usedTools.includes("apply_patch"));
});

test("exported tasks can be scored independently without overwriting existing work", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-eval-test-"));
  try {
    assert.equal(run("--prepare", root).status, 0);
    const first = tasks[0];
    for (const [name, content] of Object.entries(first.demoFiles)) {
      fs.writeFileSync(path.join(root, first.id, name), content);
    }
    const before = fs.readFileSync(path.join(root, first.id, "src/average.cjs"), "utf8");
    assert.notEqual(run("--prepare", root).status, 0);
    assert.equal(fs.readFileSync(path.join(root, first.id, "src/average.cjs"), "utf8"), before);
    const scored = run("--score", root);
    assert.equal(scored.status, 1);
    const report = JSON.parse(scored.stdout);
    assert.equal(report.mode, "external");
    assert.equal(report.summary.passed, 1);
    assert.equal(report.tasks.find((task) => task.id === first.id).passed, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
