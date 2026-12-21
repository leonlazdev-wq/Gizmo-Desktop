import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const settingsStore = require("../electron/settings-store");
const secretsStore = require("../electron/secrets-store");
const providerClient = require("../electron/provider-client");
const skillsStore = require("../electron/skills-store");
const workspaceTools = require("../electron/workspace-tools");
const { parseSkydiveAction, SkydiveEngine } = require("../electron/skydive/engine");
const { DesktopDriver } = require("../electron/skydive/desktop-driver");
const { extractToolCall, dispatchDesktopTool } = require("../electron/agent-loop");
const gizmoTools = require("../electron/gizmo-tools");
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

test("gizmo utility tools, file diffs/revert, goals, and artifacts work cleanly", async () => {
  assert.equal(gizmoTools.safeCalculate("sqrt(81) * 5 + 3").result, 48);
  assert.equal(gizmoTools.convertUnits(100, "c", "f").result, 212);
  assert.equal(gizmoTools.convertUnits(2, "km", "m").result, 2000);
  assert.ok(gizmoTools.getSystemStats().cpus >= 1);

  const dir = makeTempDir();
  try {
    const w = workspaceTools.writeFile(dir, "app.js", "const x = 1;\n");
    assert.equal(w.canRevert, true);
    const e = workspaceTools.editFile(dir, "app.js", "const x = 1;", "const x = 42;");
    assert.match(e.diff, /- const x = 1;/);
    assert.match(e.diff, /\+ const x = 42;/);
    workspaceTools.revertFile(dir, "app.js");
    assert.equal(workspaceTools.readFile(dir, "app.js").content, "const x = 1;\n");

    const memDir = makeTempDir();
    await gizmoTools.addMemory("User prefers Fast Mode by default", {}, memDir);
    const found = await gizmoTools.searchMemory("Fast Mode", {}, memDir);
    assert.equal(found.count, 1);
    fs.rmSync(memDir, { recursive: true, force: true });

    const events = [];
    const goalRes = await dispatchDesktopTool(
      "set_goal_plan",
      { title: "Ship Desktop", steps: [{ text: "Build", status: "done" }, { text: "Test", status: "in_progress" }] },
      { workspacePath: dir, settings: {}, onEvent: (ev) => events.push(ev) },
    );
    assert.equal(goalRes.ok, true);
    assert.equal(events[0].type, "goal_plan");
    assert.equal(events[0].plan.steps.length, 2);

    const artRes = await dispatchDesktopTool(
      "create_artifact",
      { title: "Architecture Plan", kind: "markdown", content: "# Plan\nAll good." },
      { workspacePath: dir, settings: {}, onEvent: (ev) => events.push(ev) },
    );
    assert.equal(artRes.ok, true);
    assert.equal(events[1].type, "artifact");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("API keys are encrypted at rest, never stored in plaintext settings.json, and enforce explicit Model IDs except NVIDIA NIM", async () => {
  const dir = makeTempDir();
  try {
    settingsStore.saveSettings(
      {
        nvidiaApiKey: "nvapi-super-secret-1234567890",
        openaiApiKey: "sk-proj-secret-9876543210",
        providerModels: { openai: ["gpt-5.4-custom"] },
      },
      dir,
    );

    // 1. Plaintext must NEVER appear in settings.json or secrets.enc
    const rawSettings = fs.readFileSync(path.join(dir, "settings.json"), "utf8");
    const rawVault = fs.readFileSync(path.join(dir, "secrets.enc"), "utf8");
    assert.ok(!rawSettings.includes("nvapi-super-secret"));
    assert.ok(!rawSettings.includes("sk-proj-secret"));
    assert.ok(!rawVault.includes("nvapi-super-secret"));
    assert.ok(!rawVault.includes("sk-proj-secret"));

    // 2. Public settings expose masked hints only, never plaintext
    const pub = settingsStore.loadPublicSettings(dir);
    assert.equal(pub.nvidiaApiKey, undefined);
    assert.equal(pub.secrets.nvidiaApiKey.configured, true);
    assert.match(pub.secrets.nvidiaApiKey.masked, /^nvap••••7890$/);

    // 3. Main-process settings decrypt cleanly
    const full = settingsStore.loadSettings(dir);
    assert.equal(full.nvidiaApiKey, "nvapi-super-secret-1234567890");
    assert.equal(full.openaiApiKey, "sk-proj-secret-9876543210");

    // 4. NVIDIA NIM has built-in free-tier catalog; OpenAI uses ONLY user-entered Model IDs
    const discovered = await providerClient.discoverModels({
      ...full,
      gizmoServerUrl: "",
      ollamaUrl: "",
      llamaServerUrl: "",
      lmStudioUrl: "",
    });
    const nimGroup = discovered.groups.find((g) => g.id === "nvidia");
    assert.ok(nimGroup && nimGroup.models.length >= 6);
    const oaiGroup = discovered.groups.find((g) => g.id === "openai");
    assert.deepEqual(
      oaiGroup.models.map((m) => m.id),
      ["gpt-5.4-custom"],
    );

    // 5. Missing Model ID on OpenAI throws a clear error instead of guessing
    await assert.rejects(
      () =>
        providerClient.chatCompletion({
          settings: full,
          provider: "openai",
          model: "",
          messages: [{ role: "user", content: "hi" }],
        }),
      /No Model ID selected/,
    );

    // 6. Enhanced Skydive actions parse cleanly
    const sky = parseSkydiveAction(
      '{"thought":"Write essay","caption":"Writing paragraph","action":"write_text","text":"Line 1\\nLine 2","press_enter":true,"to_x":700,"to_y":400}',
    );
    assert.equal(sky.action, "write_text");
    assert.equal(sky.press_enter, true);
    assert.equal(sky.to_x, 700);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
