import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { applyPatch, revertFile, getDiffs, clearDiffs } = require("../electron/workspace-tools");
const { inspectUnifiedPatch } = require("../electron/unified-patch");
const { runAgentTurn, getToolSpecsForMode } = require("../electron/agent-loop");

const patch = [
  "diff --git a/src/value.cjs b/src/value.cjs", "--- a/src/value.cjs", "+++ b/src/value.cjs",
  "@@ -1 +1 @@", "-module.exports = 1;", "+module.exports = 2;",
  "diff --git a/new.cjs b/new.cjs", "new file mode 100644", "--- /dev/null", "+++ b/new.cjs",
  "@@ -0,0 +1 @@", "+module.exports = 3;",
  "diff --git a/old.cjs b/old.cjs", "deleted file mode 100644", "--- a/old.cjs", "+++ /dev/null",
  "@@ -1 +0,0 @@", "-module.exports = 0;", "",
].join("\n");

function fixture(nested = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-patch-"));
  if (nested) execFileSync("git", ["init", "-q", root]);
  const workspace = nested ? path.join(root, "project") : root;
  fs.mkdirSync(path.join(workspace, "src"), { recursive: true });
  fs.writeFileSync(path.join(workspace, "src/value.cjs"), "module.exports = 1;\n");
  fs.writeFileSync(path.join(workspace, "old.cjs"), "module.exports = 0;\n");
  return { workspace, cleanup() { clearDiffs(workspace); fs.rmSync(root, { recursive: true, force: true }); } };
}

test("unified patches update, create and delete files and can be reverted per file", () => {
  for (const nested of [false, true]) {
    const { workspace, cleanup } = fixture(nested);
    try {
      assert.deepEqual(inspectUnifiedPatch(workspace, patch).files, ["src/value.cjs", "new.cjs", "old.cjs"]);
      const result = applyPatch(workspace, patch);
      assert.equal(result.files.length, 3);
      assert.match(result.diff, /\+ module\.exports = 2;/);
      assert.equal(fs.readFileSync(path.join(workspace, "src/value.cjs"), "utf8"), "module.exports = 2;\n");
      assert.equal(fs.readFileSync(path.join(workspace, "new.cjs"), "utf8"), "module.exports = 3;\n");
      assert.equal(fs.existsSync(path.join(workspace, "old.cjs")), false);
      assert.equal(getDiffs(workspace).length, 3);
      for (const file of result.files) revertFile(workspace, file.path);
      assert.equal(fs.readFileSync(path.join(workspace, "src/value.cjs"), "utf8"), "module.exports = 1;\n");
      assert.equal(fs.existsSync(path.join(workspace, "new.cjs")), false);
      assert.equal(fs.readFileSync(path.join(workspace, "old.cjs"), "utf8"), "module.exports = 0;\n");
    } finally { cleanup(); }
  }
});

test("a failed hunk leaves every file unchanged", () => {
  const { workspace, cleanup } = fixture();
  try {
    assert.throws(() => applyPatch(workspace, patch.replace("-module.exports = 0;", "-missing;")), /could not be applied/);
    assert.equal(fs.readFileSync(path.join(workspace, "src/value.cjs"), "utf8"), "module.exports = 1;\n");
    assert.equal(fs.existsSync(path.join(workspace, "new.cjs")), false);
    assert.equal(getDiffs(workspace).length, 0);
    assert.throws(() => applyPatch(workspace, "GIT binary patch\n"), /text changes/);
  } finally { cleanup(); }
});

test("patches preserve each file's line endings and reject mixed endings before writing", () => {
  const { workspace, cleanup } = fixture();
  const file = path.join(workspace, "src/value.cjs");
  try {
    fs.writeFileSync(file, "module.exports = 1;\r\n");
    const result = applyPatch(workspace, patch);
    assert.equal(fs.readFileSync(file, "utf8"), "module.exports = 2;\r\n");
    assert.equal(fs.readFileSync(path.join(workspace, "new.cjs"), "utf8"), "module.exports = 3;\n");
    for (const item of result.files) revertFile(workspace, item.path, item.revision);
    assert.equal(fs.readFileSync(file, "utf8"), "module.exports = 1;\r\n");
    fs.writeFileSync(file, "module.exports = 1;\r\n// mixed\n");
    assert.throws(() => applyPatch(workspace, patch), /mixed line endings/);
    assert.equal(fs.readFileSync(file, "utf8"), "module.exports = 1;\r\n// mixed\n");
    assert.equal(fs.existsSync(path.join(workspace, "new.cjs")), false);
  } finally { cleanup(); }
});

test("patches respect scoped instructions and edit approval in the agent loop", async () => {
  const { workspace, cleanup } = fixture();
  fs.writeFileSync(path.join(workspace, "src/AGENTS.md"), "Keep CommonJS exports.\n");
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-patch-skills-"));
  let step = 0;
  let approvals = 0;
  const call = `<tool_call>${JSON.stringify({ tool: "apply_patch", params: { patch } })}</tool_call>`;
  try {
    assert.ok(getToolSpecsForMode("code").some((spec) => spec.name === "apply_patch"));
    const result = await runAgentTurn({
      workspacePath: workspace, skillBaseDir: data, userMessage: "Update the modules",
      settings: { code: { approvalMode: "suggest" } },
      requestApproval: async () => { approvals++; return true; },
      chatCompletionFn: async ({ messages }) => {
        if (step++ === 0) return call;
        if (step === 2) {
          assert.match(messages.at(-1).content, /Keep CommonJS exports/);
          assert.equal(fs.readFileSync(path.join(workspace, "src/value.cjs"), "utf8"), "module.exports = 1;\n");
          return call;
        }
        return "Updated the modules.";
      },
    });
    assert.equal(approvals, 2);
    assert.deepEqual(result.toolCalls.map((item) => item.status), ["error", "done"]);
    assert.equal(fs.readFileSync(path.join(workspace, "src/value.cjs"), "utf8"), "module.exports = 2;\n");
  } finally { cleanup(); fs.rmSync(data, { recursive: true, force: true }); }
});
