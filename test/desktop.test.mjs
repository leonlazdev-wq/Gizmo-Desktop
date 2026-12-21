import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const settingsStore = require("../electron/settings-store");
const skillsStore = require("../electron/skills-store");
const workspaceTools = require("../electron/workspace-tools");
const { parseSkydiveAction, SkydiveEngine } = require("../electron/skydive/engine");
const { DesktopDriver } = require("../electron/skydive/desktop-driver");
const { extractToolCall } = require("../electron/agent-loop");
const { parseWakeCommand } = await import("../src/lib/wakeword.js");

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-desktop-test-"));
}

test("settings store merges and persists securely", () => {
  const dir = makeTempDir();
  try {
    const def = settingsStore.loadSettings(dir);
    assert.equal(def.effort, "medium");
    assert.equal(def.skydive.wakeWord, "hey gizmo");

    const updated = settingsStore.saveSettings(
      { effort: "high", skydive: { executionMode: "guide" } },
      dir,
    );
    assert.equal(updated.effort, "high");
    assert.equal(updated.skydive.executionMode, "guide");
    assert.equal(updated.skydive.wakeWord, "hey gizmo");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("skills store creates, toggles, prompts, and deletes custom SKILL.md skills", () => {
  const dir = makeTempDir();
  try {
    const created = skillsStore.createOrUpdateSkill(
      {
        name: "Rust Systems Audit",
        category: "Engineering",
        description: "Check unsafe blocks and lifetimes",
        triggers: "rust, cargo",
        instructions: "1. Audit unsafe blocks.\n2. Run cargo clippy.",
      },
      dir,
    );
    assert.equal(created.slug, "rust-systems-audit");
    assert.ok(fs.existsSync(path.join(dir, "skills", "rust-systems-audit", "SKILL.md")));

    const all = skillsStore.listSkills(dir);
    assert.ok(all.some((s) => s.slug === "rust-systems-audit" && s.enabled));

    const prompt = skillsStore.buildActiveSkillsPrompt(dir);
    assert.match(prompt, /Rust Systems Audit/);

    const afterToggle = skillsStore.toggleSkill(created.id, false, dir);
    assert.equal(afterToggle.find((s) => s.id === created.id).enabled, false);

    const afterDelete = skillsStore.deleteCustomSkill("rust-systems-audit", dir);
    assert.ok(!afterDelete.some((s) => s.slug === "rust-systems-audit"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("workspace tools read, write, edit, search, and block path traversal", () => {
  const dir = makeTempDir();
  try {
    workspaceTools.writeFile(dir, "src/hello.js", "const greeting = 'hello world';\n");
    const listed = workspaceTools.listFiles(dir, ".");
    assert.ok(listed.entries.some((e) => e.path === "src/hello.js"));

    workspaceTools.editFile(dir, "src/hello.js", "hello world", "hey gizmo");
    const read = workspaceTools.readFile(dir, "src/hello.js");
    assert.match(read.content, /hey gizmo/);

    const found = workspaceTools.searchCode(dir, "hey gizmo");
    assert.equal(found.matches.length, 1);
    assert.equal(found.matches[0].path, "src/hello.js");

    assert.throws(() => workspaceTools.readFile(dir, "../../etc/passwd"), /escapes workspace/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("wake-word parser extracts Hey Gizmo commands cleanly", () => {
  const a = parseWakeCommand("Hey Gizmo open Firefox and go to GitHub");
  assert.equal(a.matched, true);
  assert.equal(a.command, "open Firefox and go to GitHub");

  const b = parseWakeCommand("Hey Gizmo");
  assert.equal(b.matched, true);
  assert.equal(b.command, "");

  const c = parseWakeCommand("just talking normally");
  assert.equal(c.matched, false);
});

test("Skydive parser & safety approval guard work cleanly", () => {
  const parsed = parseSkydiveAction(
    '```json\n{"thought":"Found Save","caption":"Clicking Save","action":"click","x":420,"y":610,"destructive":false}\n```',
  );
  assert.equal(parsed.action, "click");
  assert.equal(parsed.x, 420);
  assert.equal(parsed.y, 610);

  const driver = new DesktopDriver({});
  const caps = driver.getCapabilities();
  assert.equal(caps.platform, process.platform);
  assert.equal(caps.driverReady, true);

  const engine = new SkydiveEngine({ driver });
  assert.equal(
    engine._needsApproval({ action: "click", caption: "Delete repository" }, "destructive"),
    true,
  );
  assert.equal(
    engine._needsApproval({ action: "click", caption: "Open settings" }, "destructive"),
    false,
  );
  assert.equal(
    engine._needsApproval({ action: "click", caption: "Open settings" }, "every_click"),
    true,
  );
});

test("agent-loop extracts structured tool_call blocks", () => {
  const call = extractToolCall(
    'Let me check.\n<tool_call>{"tool":"read_file","params":{"path":"README.md"}}</tool_call>',
  );
  assert.equal(call.tool, "read_file");
  assert.equal(call.params.path, "README.md");
});
