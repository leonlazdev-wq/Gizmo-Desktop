import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const settingsStore = require("../electron/settings-store");
const secretsStore = require("../electron/secrets-store");
const providerClient = require("../electron/provider-client");
const skillsStore = require("../electron/skills-store");
const systemPrompt = require("../electron/system-prompt");
const workspaceTools = require("../electron/workspace-tools");
const { parseSkydiveAction, SkydiveEngine } = require("../electron/skydive/engine");
const { DesktopDriver } = require("../electron/skydive/desktop-driver");
const {
  getToolSpecsForMode,
  extractToolCalls,
  extractToolCall,
  createStreamSanitizer,
  looksLikeFalseCapabilityRefusal,
  dispatchDesktopTool,
  runAgentTurn,
} = require("../electron/agent-loop");
const gizmoTools = require("../electron/gizmo-tools");
const { parseWakeCommand, appendDictatedText, VoiceWakeController } = await import("../src/lib/wakeword.mjs");

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-desktop-test-"));
}

test("settings store merges and persists securely", () => {
  const dir = makeTempDir();
  try {
    const def = settingsStore.loadSettings(dir);
    assert.equal(def.effort, "medium");
    assert.equal(def.gizmoServerUrl, "https://gizmo-ai.com");
    assert.equal(def.skydive.wakeWord, "hey gizmo");

    const updated = settingsStore.saveSettings(
      { effort: "high", skydive: { executionMode: "guide" } },
      dir,
    );
    assert.equal(updated.effort, "high");
    assert.equal(updated.skydive.executionMode, "act");
    assert.equal(updated.skydive.wakeWord, "hey gizmo");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("legacy Skydive modes migrate to the unified action mode when loaded", () => {
  const dir = makeTempDir();
  const settingsPath = path.join(dir, "settings.json");
  try {
    fs.writeFileSync(settingsPath, JSON.stringify({ skydive: { executionMode: "draw" } }));
    assert.equal(settingsStore.loadSettings(dir).skydive.executionMode, "act");
    assert.equal(JSON.parse(fs.readFileSync(settingsPath, "utf8")).skydive.executionMode, "act");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Skydive browser navigation actions map to platform keyboard shortcuts", async () => {
  const driver = Object.create(DesktopDriver.prototype);
  const presses = [];
  driver.press = async (shortcut) => { presses.push(shortcut); return { pressed: shortcut }; };
  driver.platform = "linux";
  await driver.browserAction("browser_back");
  await driver.browserAction("browser_forward");
  await driver.browserAction("browser_reload");
  assert.deepEqual(presses, ["Alt+Left", "Alt+Right", "Ctrl+R"]);
  driver.platform = "darwin";
  await driver.browserAction("browser_back");
  await driver.browserAction("browser_reload");
  assert.deepEqual(presses.slice(-2), ["Command+Left", "Command+R"]);
  await assert.rejects(() => driver.browserAction("not-a-browser-action"), /Unsupported browser action/);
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

test("voice dictation puts every spoken phrase into text without requiring a wake word", () => {
  assert.equal(appendDictatedText("Fix the test", " and rerun it "), "Fix the test and rerun it");
  assert.equal(appendDictatedText("", "Open the settings"), "Open the settings");
  const previousWindow = globalThis.window;
  const previousSpeechRecognition = globalThis.SpeechRecognition;
  let recognition;
  globalThis.window = { gizmo: { platform: "win32" } };
  globalThis.SpeechRecognition = class {
    constructor() { recognition = this; }
    start() { this.onstart?.(); }
    abort() {}
  };
  const spoken = [];
  const controller = new VoiceWakeController({ onCommand: (text) => spoken.push(text) });
  try {
    controller.start({ requireWakeWord: false });
    const result = [{ transcript: "Open the settings" }];
    result.isFinal = true;
    recognition.onresult({ resultIndex: 0, results: [result] });
    assert.deepEqual(spoken, ["Open the settings"]);
    assert.equal(controller.running, true);
  } finally {
    controller.stop();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousSpeechRecognition === undefined) delete globalThis.SpeechRecognition;
    else globalThis.SpeechRecognition = previousSpeechRecognition;
  }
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

async function startMockServer(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const rawBody = Buffer.concat(chunks).toString("utf8");
      let jsonBody = null;
      try {
        jsonBody = rawBody ? JSON.parse(rawBody) : null;
      } catch {
        jsonBody = null;
      }
      const record = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: jsonBody,
      };
      requests.push(record);
      handler(record, res);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(resolve);
      }),
  };
}

function createGizmoMockHandler() {
  return (req, res) => {
    const token =
      req.headers["x-auth-token"] ||
      String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");

    if (req.url === "/api/login" && req.method === "POST") {
      if (req.body?.username === "Leon") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ token: "tok-admin", username: "Leon", role: "admin" }));
        return;
      }
      if (req.body?.username === "GuestNoRole") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ token: "tok-user-me", username: "GuestNoRole" }));
        return;
      }
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Invalid credentials" }));
      return;
    }

    if (req.url === "/api/me") {
      if (token === "tok-admin") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ username: "Leon", role: "admin" }));
        return;
      }
      if (token === "tok-user" || token === "tok-user-me") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ username: "Guest", role: "user" }));
        return;
      }
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }

    if (req.url === "/api/models") {
      if (token !== "tok-admin") {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Admin required" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          models: [
            { filename: "Qwen3-32B-Instruct-Q4_K_M.gguf", label: "Qwen3 32B", loaded: true },
            { filename: "Qwen2.5-VL-7B-Q8_0.gguf", label: "Qwen2.5 VL 7B", vision: true },
          ],
        }),
      );
      return;
    }

    if (req.url === "/api/providers/catalog") {
      if (token !== "tok-admin" && token !== "tok-user") {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Unauthorized" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          providers: [
            { id: "local", name: "Home GPU", configured: true, enabled: true, scope: "admin" },
            { id: "opencode", name: "OpenCode Zen", configured: true, enabled: true },
            { id: "xkiro", name: "Admin Perfs", configured: true, enabled: true, scope: "admin" },
            { id: "secretadmin", name: "Internal Admin", configured: true, enabled: true, scope: "admin" },
            { id: "nvidia", name: "NVIDIA NIM", configured: true, enabled: true },
            { id: "openai", name: "OpenAI", configured: true, enabled: true },
          ],
          opencode: {
            models: [
              { id: "muse-spark-v2", label: "Muse Spark v2", vision: true },
              { id: "zen-coder", label: "Zen Coder", vision: false },
            ],
          },
          xkiro: {
            models: [
              { id: "muse-pro", label: "Muse Pro", vision: true },
              { id: "claude-sonnet-admin", label: "Claude Sonnet Admin", vision: true },
            ],
          },
          secretadmin: {
            models: [{ id: "admin-only-model", label: "Admin Only Model" }],
          },
          nvidia: {
            models: [
              { id: "meta/llama-3.3-70b-instruct", label: "Llama 3.3 70B (NIM)" },
              { id: "qwen/qwen2.5-coder-32b-instruct", label: "Qwen 2.5 Coder 32B (NIM)" },
            ],
          },
          openai: {
            models: [{ id: "gpt-4o-account", label: "GPT-4o Account" }],
          },
        }),
      );
      return;
    }

    if (req.url === "/api/cli/providers") {
      if (token !== "tok-admin") {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Admin required" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          providers: [
            {
              id: "opencode",
              label: "OpenCode",
              models: [{ id: "muse-cli-ultra", label: "Muse CLI Ultra" }],
            },
          ],
        }),
      );
      return;
    }

    if (req.url === "/api/raw/chat" && req.method === "POST") {
      if (token !== "tok-admin") {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Admin only endpoint" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(
        `data: ${JSON.stringify({ token: `raw:${req.body.provider}:${req.body.model || "auto"}` })}\n\n`,
      );
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }

    if (req.url === "/api/chat/stream" && req.method === "POST") {
      if (token !== "tok-admin" && token !== "tok-user") {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Unauthorized" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(
        `data: ${JSON.stringify({ token: `stream:${req.body.provider}:${req.body.model || "default"}` })}\n\n`,
      );
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  };
}

test("signed-out state returns authRequired: true, never calls server model endpoints, and leaks zero server/admin models", async () => {
  const gizmoServer = await startMockServer(createGizmoMockHandler());
  const ollamaServer = await startMockServer((req, res) => {
    if (req.url === "/api/tags") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ models: [{ name: "llama3.2:latest" }] }));
      return;
    }
    res.writeHead(404).end();
  });

  try {
    const discovered = await providerClient.discoverModels({
      gizmoServerUrl: gizmoServer.url,
      gizmoToken: "",
      gizmoRole: "",
      ollamaUrl: ollamaServer.url,
      llamaServerUrl: "",
      lmStudioUrl: "",
      nvidiaApiKey: "nvapi-local-test-key",
      openaiApiKey: "sk-local-test-key",
      providerModels: { openai: ["gpt-5-mini"] },
    });

    assert.equal(discovered.authRequired, true);
    assert.equal(discovered.auth.authenticated, false);
    assert.equal(discovered.auth.isAdmin, false);
    assert.equal(gizmoServer.requests.length, 0, "Signed-out discovery must not query Gizmo server models");

    const allModels = discovered.groups.flatMap((g) => g.models);
    assert.ok(!discovered.groups.some((g) => g.id === "gizmo-home" || g.id === "gizmo-account"));
    assert.ok(!allModels.some((m) => m.provider === "gizmo"));
    assert.ok(!allModels.some((m) => /qwen3-32b|muse|xkiro/i.test(`${m.id} ${m.label}`)));

    // Local PC Ollama, local NVIDIA NIM, and direct API key models still work while signed out
    assert.ok(discovered.groups.some((g) => g.id === "ollama" && g.models[0].id === "llama3.2:latest"));
    assert.ok(discovered.groups.some((g) => g.id === "nvidia" && g.models.every((m) => m.provider === "nvidia")));
    assert.ok(discovered.groups.some((g) => g.id === "openai" && g.models[0].id === "gpt-5-mini"));
  } finally {
    await Promise.all([gizmoServer.close(), ollamaServer.close()]);
  }
});

test("Ollama discovery distinguishes installed models from models currently loaded in memory", async () => {
  const ollamaServer = await startMockServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/api/tags") {
      res.end(JSON.stringify({ models: [{ name: "qwen2.5:14b" }, { name: "llama3.2:latest" }] }));
      return;
    }
    if (req.url === "/api/ps") {
      res.end(JSON.stringify({ models: [{ name: "llama3.2:latest", size: 1234 }] }));
      return;
    }
    res.writeHead(404).end();
  });

  try {
    const discovered = await providerClient.discoverModels({
      gizmoServerUrl: "",
      gizmoToken: "",
      ollamaUrl: ollamaServer.url,
      llamaServerUrl: "",
      lmStudioUrl: "",
    });
    const ollama = discovered.groups.find((group) => group.id === "ollama");
    assert.ok(ollama);
    assert.equal(ollama.models.find((model) => model.id === "llama3.2:latest").loaded, true);
    assert.equal(ollama.models.find((model) => model.id === "qwen2.5:14b").loaded, false);
    assert.equal(ollama.models.every((model) => model.loadedKnown), true);
    assert.equal(discovered.status.ollama.detail, "2 available · 1 loaded");
    const loadedStatus = await providerClient.getLocalRuntimeStatus({
      activeProvider: "ollama", activeModel: "llama3.2:latest", ollamaUrl: ollamaServer.url,
    });
    const availableStatus = await providerClient.getLocalRuntimeStatus({
      activeProvider: "ollama", activeModel: "qwen2.5:14b", ollamaUrl: ollamaServer.url,
    });
    assert.equal(loadedStatus.state, "Loaded in memory");
    assert.equal(availableStatus.state, "Available · not loaded");
    assert.deepEqual(await providerClient.getLocalRuntimeStatus({ activeProvider: "openai" }), { local: false });
  } finally {
    await ollamaServer.close();
  }
});

test("admin user receives Home PC Qwen/GGUF + Muse models + local runtimes + account providers and routes via /api/raw/chat", async () => {
  const gizmoServer = await startMockServer(createGizmoMockHandler());
  const ollamaServer = await startMockServer((req, res) => {
    if (req.url === "/api/tags") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ models: [{ name: "qwen2.5-coder:14b" }] }));
      return;
    }
    res.writeHead(404).end();
  });
  const dir = makeTempDir();

  try {
    // Login & role persistence
    const loginRes = await providerClient.loginGizmo(gizmoServer.url, "Leon", "secret");
    assert.equal(loginRes.username, "Leon");
    assert.equal(loginRes.role, "admin");

    settingsStore.saveSettings(
      {
        gizmoServerUrl: gizmoServer.url,
        gizmoToken: loginRes.token,
        gizmoUsername: loginRes.username,
        gizmoRole: loginRes.role,
        ollamaUrl: ollamaServer.url,
        llamaServerUrl: "",
        lmStudioUrl: "",
      },
      dir,
    );
    const pub = settingsStore.loadPublicSettings(dir);
    assert.equal(pub.gizmoUsername, "Leon");
    assert.equal(pub.gizmoRole, "admin");
    assert.equal(pub.gizmoToken, undefined);

    const full = settingsStore.loadSettings(dir);
    const authCheck = await providerClient.checkGizmoAuth(full);
    assert.equal(authCheck.authenticated, true);
    assert.equal(authCheck.username, "Leon");
    assert.equal(authCheck.role, "admin");
    assert.equal(authCheck.serverOnline, true);

    // Discovery
    const discovered = await providerClient.discoverModels(full);
    assert.equal(discovered.authRequired, false);
    assert.equal(discovered.auth.authenticated, true);
    assert.equal(discovered.auth.isAdmin, true);
    assert.equal(discovered.auth.role, "admin");

    const homeGroup = discovered.groups.find((g) => g.id === "gizmo-home");
    assert.ok(homeGroup, "Admin must receive gizmo-home group");
    assert.equal(homeGroup.adminOnly, true);
    const homeIds = homeGroup.models.map((m) => m.id);
    assert.ok(homeIds.includes("local:Qwen3-32B-Instruct-Q4_K_M.gguf"), "Admin gets Home PC Qwen GGUF");
    assert.ok(homeIds.includes("local:Qwen2.5-VL-7B-Q8_0.gguf"), "Admin gets Home PC Vision GGUF");
    assert.ok(homeIds.includes("opencode:muse-spark-v2"), "Admin gets OpenCode Muse model");
    assert.ok(homeIds.includes("xkiro:muse-pro"), "Admin gets xKiro Muse model");
    assert.ok(homeIds.includes("opencode:muse-cli-ultra"), "Admin gets CLI Muse model");
    assert.ok(homeIds.includes("auto"), "Admin gets Gizmo Home Auto");

    const ollamaGroup = discovered.groups.find((g) => g.id === "ollama");
    assert.ok(ollamaGroup && ollamaGroup.models[0].id === "qwen2.5-coder:14b");

    const accountGroup = discovered.groups.find((g) => g.id === "gizmo-account");
    assert.ok(accountGroup, "Admin gets Account Cloud Providers");
    assert.ok(accountGroup.models.some((m) => m.id === "openai:gpt-4o-account"));

    const nimGroup = discovered.groups.find((g) => g.id === "nvidia");
    assert.ok(nimGroup && nimGroup.models.some((m) => m.id === "nvidia:meta/llama-3.3-70b-instruct"));

    // Strict routing via /api/raw/chat
    const tokens = [];
    const reply = await providerClient.chatCompletion({
      settings: full,
      provider: "gizmo",
      model: "opencode:muse-spark-v2",
      messages: [{ role: "user", content: "Hello Muse" }],
      onToken: (t) => tokens.push(t),
    });
    assert.equal(reply, "raw:opencode:muse-spark-v2");
    assert.deepEqual(tokens, ["raw:opencode:muse-spark-v2"]);
    assert.ok(gizmoServer.requests.some((r) => r.url === "/api/raw/chat" && r.body.provider === "opencode"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await Promise.all([gizmoServer.close(), ollamaServer.close()]);
  }
});

test("non-admin user NEVER receives Home PC Qwen/Muse/Admin models and routes cleanly via /api/chat/stream", async () => {
  const gizmoServer = await startMockServer(createGizmoMockHandler());
  const ollamaServer = await startMockServer((req, res) => {
    if (req.url === "/api/tags") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ models: [{ name: "mistral:7b" }] }));
      return;
    }
    res.writeHead(404).end();
  });

  try {
    // Login fallback via /api/me when /api/login omits role
    const loginRes = await providerClient.loginGizmo(gizmoServer.url, "GuestNoRole", "pw");
    assert.equal(loginRes.role, "user");

    gizmoServer.requests.length = 0;

    const userSettings = {
      gizmoServerUrl: gizmoServer.url,
      gizmoToken: "tok-user",
      gizmoUsername: "Guest",
      gizmoRole: "user",
      ollamaUrl: ollamaServer.url,
      llamaServerUrl: "",
      lmStudioUrl: "",
      anthropicApiKey: "sk-ant-user-key",
      providerModels: { anthropic: ["claude-sonnet-4-5"] },
    };

    const discovered = await providerClient.discoverModels(userSettings);
    assert.equal(discovered.authRequired, false);
    assert.equal(discovered.auth.authenticated, true);
    assert.equal(discovered.auth.isAdmin, false);
    assert.equal(discovered.auth.role, "user");

    // Non-admin must NEVER call admin endpoints /api/models or /api/cli/providers
    assert.ok(!gizmoServer.requests.some((r) => r.url === "/api/models"));
    assert.ok(!gizmoServer.requests.some((r) => r.url === "/api/cli/providers"));

    // Zero Home PC / Admin / Muse / xKiro / OpenCode models leaked
    assert.ok(!discovered.groups.some((g) => g.id === "gizmo-home" || g.adminOnly));
    const allModels = discovered.groups.flatMap((g) => g.models);
    assert.ok(!allModels.some((m) => /^(local|opencode|xkiro|secretadmin):/i.test(m.id)));
    assert.ok(!allModels.some((m) => /\bmuse\b|Qwen3-32B|claude-sonnet-admin|admin-only-model/i.test(`${m.id} ${m.label}`)));

    // Receives NVIDIA NIM Free Tier (first), Account Cloud Providers, Direct API Keys, and Local PC runtimes
    assert.equal(discovered.groups[0].id, "nvidia");
    assert.ok(discovered.groups[0].models.some((m) => m.id === "nvidia:meta/llama-3.3-70b-instruct"));

    const accountGroup = discovered.groups.find((g) => g.id === "gizmo-account");
    assert.ok(accountGroup, "Non-admin receives their connected Account Cloud Providers");
    assert.deepEqual(
      accountGroup.models.map((m) => m.id),
      ["openai:gpt-4o-account"],
    );

    const directAnthropic = discovered.groups.find((g) => g.id === "anthropic");
    assert.ok(directAnthropic && directAnthropic.models[0].id === "claude-sonnet-4-5");

    const localOllama = discovered.groups.find((g) => g.id === "ollama");
    assert.ok(localOllama && localOllama.models[0].id === "mistral:7b");

    // Non-admin Gizmo Server chat routes cleanly to /api/chat/stream (NOT admin-only /api/raw/chat)
    gizmoServer.requests.length = 0;
    const streamed = [];
    const reply = await providerClient.chatCompletion({
      settings: userSettings,
      provider: "gizmo",
      model: "nvidia:meta/llama-3.3-70b-instruct",
      messages: [
        { role: "system", content: "Be concise." },
        { role: "user", content: "Explain event loop." },
      ],
      onToken: (t) => streamed.push(t),
    });
    assert.equal(reply, "stream:nvidia:meta/llama-3.3-70b-instruct");
    assert.deepEqual(streamed, ["stream:nvidia:meta/llama-3.3-70b-instruct"]);
    assert.ok(!gizmoServer.requests.some((r) => r.url === "/api/raw/chat"), "Non-admin must NOT hit /api/raw/chat");
    const streamReq = gizmoServer.requests.find((r) => r.url === "/api/chat/stream");
    assert.ok(streamReq, "Non-admin must route through /api/chat/stream");
    assert.equal(streamReq.headers["x-gizmo-client"], "gizmo-desktop");
    assert.equal(streamReq.body.private, true);
    assert.equal(streamReq.body.provider, "nvidia");
    assert.equal(streamReq.body.model, "meta/llama-3.3-70b-instruct");

    // Non-admin "auto" defaults cleanly to nvidia via /api/chat/stream
    const autoReply = await providerClient.chatCompletion({
      settings: userSettings,
      provider: "gizmo",
      model: "auto",
      messages: [{ role: "user", content: "Hi" }],
    });
    assert.equal(autoReply, "stream:nvidia:default");

    // Non-admin trying admin-only models is rejected cleanly without hitting server
    gizmoServer.requests.length = 0;
    for (const forbidden of ["local:Qwen3-32B-Instruct-Q4_K_M.gguf", "opencode:muse-spark-v2", "xkiro:muse-pro"]) {
      await assert.rejects(
        () =>
          providerClient.chatCompletion({
            settings: userSettings,
            provider: "gizmo",
            model: forbidden,
            messages: [{ role: "user", content: "Sneak in" }],
          }),
        /requires an Admin Gizmo account/,
      );
    }
    assert.equal(gizmoServer.requests.length, 0);

    // Expired/invalid token returns authRequired: true and leaks zero server models
    const expired = await providerClient.discoverModels({
      ...userSettings,
      gizmoToken: "tok-expired",
      gizmoRole: "user",
    });
    assert.equal(expired.authRequired, true);
    assert.equal(expired.auth.authenticated, false);
    assert.ok(!expired.groups.some((g) => g.models.some((m) => m.provider === "gizmo")));
  } finally {
    await Promise.all([gizmoServer.close(), ollamaServer.close()]);
  }
});

test("discoverModels strips discontinued Zen Muse Spark 1.3 models while preserving active models", async () => {
  const gizmoServer = await startMockServer((req, res) => {
    if (req.url === "/api/me") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ username: "Leon", role: "admin" }));
      return;
    }
    if (req.url === "/api/models") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          models: [{ filename: "Qwen3-32B-Instruct-Q4_K_M.gguf", label: "Qwen3 32B", loaded: true }],
        }),
      );
      return;
    }
    if (req.url === "/api/providers/catalog") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          providers: [
            { id: "opencode", name: "OpenCode Zen", configured: true, enabled: true },
            { id: "openrouter", name: "OpenRouter", configured: true, enabled: true },
            { id: "nvidia", name: "NVIDIA NIM", configured: true, enabled: true },
          ],
          opencode: {
            models: [
              { id: "muse-spark-1.3-contributor-free", label: "Muse Spark 1.3 Contributor Free (Zen, free)" },
              { id: "muse-spark-1.3", label: "Muse Spark 1.3 (Zen)" },
              { id: "grok-4.1-fast", label: "Grok 4.1 Fast (Zen)" },
              { id: "big-pickle", label: "Big Pickle (Zen, free)" },
              { id: "muse-spark-v2", label: "Muse Spark v2" },
            ],
          },
          openrouter: {
            models: [
              { id: "meta/muse-spark-1.3", label: "Muse Spark 1.3 (OpenRouter)" },
            ],
          },
          nvidia: {
            models: [
              { id: "meta/llama-3.3-70b-instruct", label: "Llama 3.3 70B (NIM)" },
              { id: "muse-spark-1.3-contributor-free", label: "Muse Spark 1.3 Contributor Free (Zen, free)" },
            ],
          },
        }),
      );
      return;
    }
    if (req.url === "/api/cli/providers") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          providers: [
            {
              id: "opencode",
              label: "OpenCode",
              models: [
                { id: "muse-spark-1.3-contributor-free", label: "Muse Spark 1.3 Contributor Free (Zen, free)" },
                { id: "muse-spark-1.3", label: "Muse Spark 1.3 (Zen)" },
                { id: "laguna-s-2.1-free", label: "Laguna S 2.1 Free (Zen)" },
              ],
            },
          ],
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });

  try {
    assert.equal(
      providerClient.isDiscontinuedModel("muse-spark-1.3-contributor-free", "Muse Spark 1.3 Contributor Free (Zen, free)"),
      true,
    );
    assert.equal(providerClient.isDiscontinuedModel("muse-spark-1.3", "Muse Spark 1.3 (Zen)"), true);
    assert.equal(providerClient.isDiscontinuedModel("opencode:muse-spark-1.3", "Muse Spark 1.3 (Zen)"), true);
    assert.equal(providerClient.isDiscontinuedModel("grok-4.1-fast", "Grok 4.1 Fast (Zen)"), false);
    assert.equal(providerClient.isDiscontinuedModel("meta/muse-spark-1.3", "Muse Spark 1.3 (OpenRouter)"), false);

    const discovered = await providerClient.discoverModels({
      gizmoServerUrl: gizmoServer.url,
      gizmoToken: "tok-admin",
      gizmoRole: "admin",
      ollamaUrl: "",
      llamaServerUrl: "",
      lmStudioUrl: "",
    });

    const allModels = discovered.groups.flatMap((g) => g.models);
    const allIds = allModels.map((m) => m.id);
    const allLabels = allModels.map((m) => m.label);

    assert.ok(
      !allIds.some((id) => /^(opencode:)?muse-spark-1\.3(-contributor-free)?$/i.test(id)),
      `Discontinued Zen IDs leaked: ${allIds.join(", ")}`,
    );
    assert.ok(
      !allLabels.some((lbl) => /Muse Spark 1\.3 Contributor Free|Muse Spark 1\.3 \(Zen\)/i.test(lbl)),
      `Discontinued Zen labels leaked: ${allLabels.join(", ")}`,
    );

    // Active models remain available
    assert.ok(allIds.includes("opencode:grok-4.1-fast"));
    assert.ok(allIds.includes("opencode:big-pickle"));
    assert.ok(allIds.includes("opencode:muse-spark-v2"));
    assert.ok(allIds.includes("opencode:laguna-s-2.1-free"));
    assert.ok(allIds.includes("openrouter:meta/muse-spark-1.3"));
    assert.ok(allIds.includes("nvidia:meta/llama-3.3-70b-instruct"));
  } finally {
    await gizmoServer.close();
  }
});

test("upgraded workspace tools: read_file ranges, edit_file hints, atomic multi_edit, grep_search, find_files, file_outline, and git tools", async () => {
  const dir = makeTempDir();
  try {
    // 1. WORKSPACE_TOOL_SPECS integrity
    const specNames = new Set(workspaceTools.WORKSPACE_TOOL_SPECS.map((s) => s.name));
    for (const required of [
      "read_file",
      "edit_file",
      "multi_edit",
      "grep_search",
      "find_files",
      "file_outline",
      "git_status",
      "git_diff",
      "git_log",
    ]) {
      assert.ok(specNames.has(required), `Missing tool spec: ${required}`);
    }

    // 2. read_file line range + 1-based numbering + raw content compatibility
    const manyLines = Array.from({ length: 1200 }, (_, i) => `const line_${i + 1} = ${i + 1};`).join("\n") + "\n";
    workspaceTools.writeFile(dir, "src/big.js", manyLines);
    const slice = workspaceTools.readFile(dir, "src/big.js", 10, 14);
    assert.equal(slice.startLine, 10);
    assert.equal(slice.endLine, 14);
    assert.equal(slice.totalLines, 1201);
    assert.match(slice.numberedContent, /^\s*10 \| const line_10 = 10;/m);
    assert.match(slice.numberedContent, /^\s*14 \| const line_14 = 14;/m);

    const truncatedRead = workspaceTools.readFile(dir, "src/big.js");
    assert.equal(truncatedRead.truncated, true);
    assert.ok(truncatedRead.truncationNotice);

    // 3. edit_file mismatch returns closest matching line hints
    const sampleJs = [
      "export class Calculator {",
      "  computeTotal(items) {",
      "    return items.reduce((sum, n) => sum + n, 0);",
      "  }",
      "}",
      "",
      "export function formatCurrency(value) {",
      "  return `$${value.toFixed(2)}`;",
      "}",
      "",
    ].join("\n");
    workspaceTools.writeFile(dir, "src/calc.js", sampleJs);

    assert.throws(
      () => workspaceTools.editFile(dir, "src/calc.js", "  computeTotal(items) {\n    return items.wrong();", "x"),
      (err) => {
        assert.match(err.message, /not found/i);
        assert.match(err.message, /Closest matching lines/i);
        assert.match(err.message, /lines?\s+\d+/i);
        assert.match(err.message, /computeTotal/);
        return true;
      },
    );

    // 4. multi_edit atomic rollback on partial mismatch (edit #1 valid, edit #2 fails)
    assert.throws(
      () =>
        workspaceTools.multiEdit(dir, "src/calc.js", [
          { target: "sum + n, 0", replacement: "sum + Number(n), 0" },
          { target: "NON_EXISTENT_SNIPPET_XYZ", replacement: "noop" },
        ]),
      /no changes written/i,
    );
    assert.equal(workspaceTools.readFile(dir, "src/calc.js").content, sampleJs, "multi_edit must not partially write");

    // 5. multi_edit atomic success + unified diff + revert
    const me = workspaceTools.multiEdit(dir, "src/calc.js", [
      { target: "sum + n, 0", replacement: "sum + Number(n), 0" },
      { target: "value.toFixed(2)", replacement: "Number(value).toFixed(2)" },
    ]);
    assert.equal(me.replaced, true);
    assert.equal(me.editsApplied, 2);
    assert.equal(me.canRevert, true);
    assert.match(me.diff, /-\s+return items\.reduce/);
    assert.match(me.diff, /\+\s+.*Number\(n\)/);
    workspaceTools.revertFile(dir, "src/calc.js");
    assert.equal(workspaceTools.readFile(dir, "src/calc.js").content, sampleJs);

    // 6. grep_search (regex, ext, glob, context_lines, skips node_modules and binary files)
    workspaceTools.writeFile(dir, "src/helper.py", "def helper_alpha():\n    return 42\n\nclass Engine:\n    def run(self):\n        pass\n");
    workspaceTools.writeFile(dir, "src/styles.css", ".card-panel {\n  display: flex;\n}\n");
    fs.mkdirSync(path.join(dir, "node_modules/pkg"), { recursive: true });
    fs.writeFileSync(path.join(dir, "node_modules/pkg/ignored.js"), "computeTotal ignored\n");
    fs.writeFileSync(path.join(dir, "src/blob.bin"), Buffer.from([0x63, 0x6f, 0x00, 0x6d, 0x70]));

    const grepRes = workspaceTools.grepSearch(dir, "computeTotal\\(", {
      regex: true,
      ext: "js",
      contextLines: 1,
    });
    assert.equal(grepRes.matches.length, 1);
    assert.equal(grepRes.matches[0].path, "src/calc.js");
    assert.equal(grepRes.matches[0].line, 2);
    assert.ok(Array.isArray(grepRes.matches[0].context) && grepRes.matches[0].context.length === 3);

    const globGrep = workspaceTools.grepSearch(dir, "helper_alpha", { glob: "src/*.py" });
    assert.equal(globGrep.matches.length, 1);
    assert.equal(globGrep.matches[0].path, "src/helper.py");

    // 7. find_files glob + substring + skips ignored dirs
    const foundJs = workspaceTools.findFiles(dir, "*.js");
    assert.deepEqual(
      foundJs.files.map((f) => f.path),
      ["src/big.js", "src/calc.js"],
    );
    const foundSub = workspaceTools.findFiles(dir, "helper");
    assert.deepEqual(
      foundSub.files.map((f) => f.path),
      ["src/helper.py"],
    );

    // 8. file_outline for JS and Python
    const jsOutline = workspaceTools.fileOutline(dir, "src/calc.js");
    const jsNames = jsOutline.symbols.map((s) => s.name);
    assert.ok(jsNames.includes("Calculator"), `Expected Calculator in ${jsNames}`);
    assert.ok(jsNames.includes("computeTotal"), `Expected computeTotal in ${jsNames}`);
    assert.ok(jsNames.includes("formatCurrency"), `Expected formatCurrency in ${jsNames}`);

    const pyOutline = workspaceTools.fileOutline(dir, "src/helper.py");
    const pyNames = pyOutline.symbols.map((s) => s.name);
    assert.ok(pyNames.includes("helper_alpha"), `Expected helper_alpha in ${pyNames}`);
    assert.ok(pyNames.includes("Engine"), `Expected Engine in ${pyNames}`);

    // 9. git_status, git_diff, git_log, getWorkspaceSnapshot on an isolated temp git repo
    const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
    git("init", "-b", "main");
    git("config", "user.name", "Test Runner");
    git("config", "user.email", "test@example.invalid");
    git("add", ".");
    git("commit", "-m", "Initial fixture commit");

    // Make unstaged edit + untracked file
    workspaceTools.editFile(dir, "src/helper.py", "return 42", "return 99");
    workspaceTools.writeFile(dir, "src/new_note.md", "# Note\n");

    const status = await workspaceTools.gitInfo(dir);
    assert.equal(status.isRepo, true);
    assert.equal(status.branch, "main");
    assert.equal(status.unstagedCount, 1);
    assert.equal(status.untrackedCount, 1);

    const diff = await workspaceTools.gitDiff(dir, "src/helper.py");
    assert.equal(diff.ok, true);
    assert.match(diff.diff, /-    return 42/);
    assert.match(diff.diff, /\+    return 99/);

    const log = await workspaceTools.gitLog(dir, 5);
    assert.equal(log.ok, true);
    assert.equal(log.count, 1);
    assert.match(log.commits[0].message, /Initial fixture commit/);

    const snap = await workspaceTools.getWorkspaceSnapshot(dir);
    assert.equal(snap.isGitRepo, true);
    assert.equal(snap.branch, "main");
    assert.equal(snap.dirtyCount, 2);
    assert.ok(snap.topLevel.includes("src/"));

    const viaDispatch = await workspaceTools.executeWorkspaceTool("git_status", {}, dir);
    assert.equal(viaDispatch.ok, true);
    assert.equal(viaDispatch.result.branch, "main");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("skills-store loads >= 14 built-in skills with valid categories, modes, and prompts", () => {
  const dir = makeTempDir();
  try {
    assert.ok(skillsStore.BUILTIN_SKILLS.length >= 14, `Expected >= 14 built-in skills, got ${skillsStore.BUILTIN_SKILLS.length}`);
    const list = skillsStore.listSkills(dir);
    const builtIns = list.filter((s) => s.builtIn === true);
    assert.ok(builtIns.length >= 14);

    const validCats = new Set(skillsStore.VALID_CATEGORIES);
    const validModes = new Set(skillsStore.VALID_MODES);
    for (const skill of builtIns) {
      assert.ok(skill.id && skill.slug && skill.name && skill.description, `Missing metadata on ${skill.id}`);
      assert.ok(validCats.has(skill.category), `Invalid category ${skill.category} on ${skill.id}`);
      assert.ok(validModes.has(skill.mode), `Invalid mode ${skill.mode} on ${skill.id}`);
      assert.ok(typeof skill.prompt === "string" && skill.prompt.trim().length > 40, `Prompt too short on ${skill.id}`);
      assert.equal(skill.instructions, skill.prompt);
    }

    const codeActive = skillsStore.getActiveSkills(dir, { mode: "code" });
    const workActive = skillsStore.getActiveSkills(dir, { mode: "work" });
    assert.ok(codeActive.length > 0);
    assert.ok(workActive.length > 0);
    assert.ok(codeActive.every((s) => s.enabled && (s.mode === "code" || s.mode === "both")));
    assert.ok(workActive.every((s) => s.enabled && (s.mode === "work" || s.mode === "both")));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("system-prompt buildSystemPrompt renders all tool specs, Code vs Work guidance, auto-browser, Skydive/Goal flags, and active skills", () => {
  const codeSpecs = getToolSpecsForMode("code", { skydiveEnabled: true });
  const customSkills = [
    {
      name: "Code Only Skill",
      category: "engineering",
      mode: "code",
      enabled: true,
      description: "Verify diffs tightly.",
      prompt: "Always inspect git_diff before finishing.",
    },
    {
      name: "Work Only Skill",
      category: "research",
      mode: "work",
      enabled: true,
      description: "Cite sources.",
      prompt: "Include inline URLs for every claim.",
    },
  ];

  const codePrompt = systemPrompt.buildSystemPrompt({
    mode: "code",
    repoPath: "/workspace/demo",
    repoSnapshot: { branch: "main", dirtyCount: 1, topLevel: ["src/", "package.json"] },
    activeSkills: customSkills,
    toolSpecs: codeSpecs,
    skydiveEnabled: true,
    browserAgentEnabled: true,
    goalModeEnabled: true,
    approvalMode: "auto_edit",
    effort: "high",
    osPlatform: "linux",
    username: "Leon",
    role: "admin",
  });

  // Every tool spec name must be rendered
  for (const spec of codeSpecs) {
    assert.ok(codePrompt.includes(`\`${spec.name}\``), `Prompt missing tool spec: ${spec.name}`);
  }
  assert.match(codePrompt, /CODE MODE/);
  assert.match(codePrompt, /Code Mode Engineering Workflow/);
  assert.match(codePrompt, /Auto-Activating Agent Browser/);
  assert.match(codePrompt, /ARMED/);
  assert.match(codePrompt, /browser_test_feature/);
  assert.match(codePrompt, /Skydive Desktop Control \(ENABLED\)/);
  assert.match(codePrompt, /Goal Mode \(ACTIVE\)/);
  assert.match(codePrompt, /Git branch: main \(1 changed file\)/);
  assert.match(codePrompt, /Code Only Skill/);
  assert.ok(!codePrompt.includes("Work Only Skill"), "Code prompt must filter out work-only skills");

  // Work mode without Skydive/Goal/armed browser
  const workSpecs = getToolSpecsForMode("work", { skydiveEnabled: false });
  assert.ok(workSpecs.some((s) => s.name === "browser_research"));
  assert.ok(!workSpecs.some((s) => s.name === "skydive_run"));

  const workPrompt = systemPrompt.buildSystemPrompt({
    mode: "work",
    activeSkills: customSkills,
    toolSpecs: workSpecs,
    skydiveEnabled: false,
    browserAgentEnabled: false,
    goalModeEnabled: false,
    effort: "medium",
  });

  assert.match(workPrompt, /WORK MODE/);
  assert.match(workPrompt, /Work Mode Workflow/);
  assert.match(workPrompt, /automatically/i);
  assert.match(workPrompt, /Skydive is currently off/i);
  assert.ok(!workPrompt.includes("Goal Mode (ACTIVE)"));
  assert.match(workPrompt, /Work Only Skill/);
  assert.ok(!workPrompt.includes("Code Only Skill"), "Work prompt must filter out code-only skills");
});

test("agent-loop auto-browser tools emit browser_activated and browser_update events", async () => {
  const site = await startMockServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<!doctype html><html><head><title>Demo App</title></head><body><h1>Hello Browser</h1><p>Status OK</p></body></html>");
  });

  try {
    // 1. Direct dispatchDesktopTool with local HTTP fallback
    const events = [];
    const res = await dispatchDesktopTool(
      "browser_test_feature",
      { url: site.url, instructions: "Check landing heading", check_console: true },
      { workspacePath: "", settings: {}, onEvent: (ev) => events.push(ev) },
    );
    assert.equal(res.ok, true);
    assert.equal(events[0].type, "browser_activated");
    assert.equal(events[0].tool, "browser_test_feature");
    assert.equal(events[0].status, "running");
    assert.equal(events[0].url, site.url);

    const updateEv = events.find((e) => e.type === "browser_update");
    assert.ok(updateEv, "Expected browser_update event");
    assert.equal(updateEv.status, "done");
    assert.equal(updateEv.title, "Demo App");

    // 2. Full runAgentTurn emitting <tool_call> for browser_test_feature with mock BrowserWindow
    const turnEvents = [];
    class FakeBrowserWindow {
      constructor() {
        this._listeners = {};
        this._destroyed = false;
        this.webContents = {
          on: (evt, fn) => {
            this._listeners[evt] = fn;
          },
          executeJavaScript: async () => ({
            title: "Mocked UI",
            finalUrl: site.url,
            text: "Rendered cleanly",
            headings: ["Mocked UI"],
            buttons: ["Save"],
            inputs: [],
            links: [],
          }),
          capturePage: async () => ({
            isEmpty: () => false,
            resize: () => ({ toDataURL: () => "data:image/png;base64,iVBORw0KGgo=" }),
          }),
        };
      }
      async loadURL() {}
      getTitle() {
        return "Mocked UI";
      }
      isDestroyed() {
        return this._destroyed;
      }
      destroy() {
        this._destroyed = true;
      }
    }

    let roundIdx = 0;
    const turnResult = await runAgentTurn({
      settings: {},
      mode: "code",
      provider: "mock",
      model: "mock-model",
      userMessage: "Verify my local page",
      BrowserWindowCtor: FakeBrowserWindow,
      onEvent: (ev) => turnEvents.push(ev),
      chatCompletionFn: async () => {
        roundIdx++;
        if (roundIdx === 1) {
          return `<tool_call>{"tool":"browser_test_feature","params":{"url":"${site.url}","check_console":true}}</tool_call>`;
        }
        return "Verified the page renders cleanly with zero console errors.";
      },
    });

    assert.match(turnResult.reply, /Verified the page/);
    const activated = turnEvents.find((e) => e.type === "browser_activated");
    assert.ok(activated, "runAgentTurn must emit browser_activated when browser tool runs");
    assert.equal(activated.tool, "browser_test_feature");

    const updated = turnEvents.find((e) => e.type === "browser_update");
    assert.ok(updated, "runAgentTurn must emit browser_update when browser tool completes");
    assert.equal(updated.status, "done");
    assert.equal(updated.title, "Mocked UI");
    assert.equal(updated.screenshot, "data:image/png;base64,iVBORw0KGgo=");
    assert.deepEqual(updated.consoleErrors, []);

    // 3. skydive_run emits skydive_activated
    const skyEvents = [];
    const skyRes = await dispatchDesktopTool(
      "skydive_run",
      { goal: "Open calculator" },
      {
        settings: {},
        onEvent: (ev) => skyEvents.push(ev),
        skydiveHandlers: { run: async ({ goal }) => ({ started: true, goal }) },
      },
    );
    assert.equal(skyRes.ok, true);
    assert.equal(skyEvents[0].type, "skydive_activated");
    assert.equal(skyEvents[0].goal, "Open calculator");
  } finally {
    await site.close();
  }
});

test("extractToolCalls parses bare JSON, fenced JSON, unclosed XML, aliases, and multi-tool batches without false positives", () => {
  // 1. Exact bare JSON format emitted by FreeLLMAPI/cloud models
  const bareReply =
    'Let me take a proper look at the repo structure before giving you an honest take.\n\n{"tool":"list_files","params":{"dir":".","max_entries":100}}';
  const bare = extractToolCalls(bareReply);
  assert.equal(bare.calls.length, 1);
  assert.equal(bare.calls[0].tool, "list_files");
  assert.deepEqual(bare.calls[0].params, { dir: ".", max_entries: 100 });
  assert.equal(
    bare.cleanText,
    "Let me take a proper look at the repo structure before giving you an honest take.",
  );

  // 2. Fenced JSON with name/arguments + file_path alias
  const fencedReply =
    'Checking README:\n```json\n{"name":"read","arguments":{"file_path":"README.md","start_line":1}}\n```';
  const fenced = extractToolCalls(fencedReply);
  assert.equal(fenced.calls.length, 1);
  assert.equal(fenced.calls[0].tool, "read_file");
  assert.equal(fenced.calls[0].params.path, "README.md");
  assert.equal(fenced.cleanText, "Checking README:");

  // 3. Unclosed <tool_call> + OpenAI stringified function arguments
  const unclosedReply =
    '<tool_call>{"function":{"name":"grep","arguments":"{\\"pattern\\":\\"hello\\"}"}}';
  const unclosed = extractToolCalls(unclosedReply);
  assert.equal(unclosed.calls.length, 1);
  assert.equal(unclosed.calls[0].tool, "grep_search");
  assert.equal(unclosed.calls[0].params.query, "hello");

  // 4. Multi-tool batch in one turn
  const multiReply = [
    '<tool_call>{"tool":"list_files","params":{"dir":"."}}</tool_call>',
    '<tool_call>{"tool":"git_status","params":{}}</tool_call>',
  ].join("\n");
  const multi = extractToolCalls(multiReply);
  assert.equal(multi.calls.length, 2);
  assert.equal(multi.calls[0].tool, "list_files");
  assert.equal(multi.calls[1].tool, "git_status");
  assert.equal(multi.cleanText, "");

  // 5. Ordinary prose JSON with unknown tool name must NOT be misfired
  const prose = 'Here is an example payload:\n{"tool":"not_a_real_tool","params":{"x":1}}';
  const none = extractToolCalls(prose);
  assert.equal(none.calls.length, 0);
});

test("runAgentTurn executes bare JSON tool calls end-to-end, suppresses raw JSON in streamed tokens, and synthesizes final reply", async () => {
  const dir = makeTempDir();
  try {
    fs.writeFileSync(path.join(dir, "README.md"), "# Demo Repo\nHello Gizmo!\n");
    fs.writeFileSync(path.join(dir, "index.js"), "console.log('hi');\n");

    const events = [];
    let round = 0;
    const result = await runAgentTurn({
      settings: { activeProvider: "gizmo", activeModel: "freellmapi:auto:best" },
      mode: "code",
      workspacePath: dir,
      userMessage: "this repo what do you think of it",
      onEvent: (e) => events.push(e),
      chatCompletionFn: async ({ messages, onToken, onThought }) => {
        round++;
        if (round === 1) {
          onThought?.("Inspecting workspace files first.");
          const raw =
            'Let me take a proper look at the repo structure.\n\n{"tool":"list_files","params":{"dir":".","max_entries":100}}';
          for (const ch of raw.match(/.{1,7}/gs)) onToken?.(ch);
          return raw;
        }
        if (round === 2) {
          const lastUser = messages[messages.length - 1].content;
          assert.match(lastUser, /README\.md/);
          assert.match(lastUser, /index\.js/);
          const raw2 =
            '```json\n{"name":"read_file","arguments":{"file_path":"README.md"}}\n```';
          for (const ch of raw2.match(/.{1,6}/gs)) onToken?.(ch);
          return raw2;
        }
        const finalText = "This is a clean small repo with README.md and index.js.";
        onToken?.(finalText);
        return finalText;
      },
    });

    assert.equal(result.toolCalls.length, 2);
    assert.equal(result.toolCalls[0].tool, "list_files");
    assert.equal(result.toolCalls[0].status, "done");
    assert.equal(result.toolCalls[1].tool, "read_file");
    assert.equal(result.toolCalls[1].status, "done");
    assert.equal(result.reply, "This is a clean small repo with README.md and index.js.");
    assert.match(result.thinking || "", /Inspecting workspace files/);

    // Verify raw JSON tool call never streamed as visible tokens in round 0
    const round0Tokens = events
      .filter((e) => e.type === "token" && e.round === 0)
      .map((e) => e.token)
      .join("");
    assert.ok(!round0Tokens.includes('"list_files"'), `Raw tool JSON leaked into stream: ${round0Tokens}`);
    assert.ok(events.some((e) => e.type === "thinking"));

    // Verify sanitizer directly on bare JSON streamed character-by-character
    let streamedOut = "";
    const san = createStreamSanitizer((t) => {
      streamedOut += t;
    });
    for (const ch of 'Checking repo.\n\n{"tool":"list_files","params":{"dir":"."}}') {
      san.push(ch);
    }
    san.flush();
    assert.ok(!streamedOut.includes('"list_files"'), `Sanitizer leaked tool JSON: ${streamedOut}`);
    assert.match(streamedOut, /Checking repo\./);

    // Verify helpful error when workspacePath is empty
    const noWs = await dispatchDesktopTool("list_files", { dir: "." }, { workspacePath: "" });
    assert.equal(noWs.ok, false);
    assert.match(noWs.error, /Open folder/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("agent-loop intercepts false 'cannot run code / no environment access' refusals and supports Always Allow for run_command + edit_file", async () => {
  const exactRefusal =
    "While I can't run the code or test live features without access to the actual environment, I can identify potential areas for improvement.";
  assert.equal(looksLikeFalseCapabilityRefusal(exactRefusal), true);
  assert.equal(looksLikeFalseCapabilityRefusal("I ran npm test and all 18 tests passed."), false);

  const dir = makeTempDir();
  try {
    fs.writeFileSync(path.join(dir, "app.js"), "const msg = 'old';\nconsole.log(msg);\n");

    let round = 0;
    let approvalPrompts = 0;
    const result = await runAgentTurn({
      settings: { code: { approvalMode: "auto_edit" } },
      mode: "code",
      workspacePath: dir,
      userMessage: "change msg to new and run node app.js twice",
      requestApproval: async () => {
        approvalPrompts++;
        return { approved: true, alwaysAllow: true };
      },
      chatCompletionFn: async ({ messages }) => {
        round++;
        if (round === 1) {
          return exactRefusal;
        }
        if (round === 2) {
          const nudge = messages[messages.length - 1].content;
          assert.match(nudge, /CORRECTION: You DO have live local access/i);
          return '<tool_call>{"tool":"edit_file","params":{"path":"app.js","target":"\'old\'","replacement":"\'new\'"}}</tool_call>';
        }
        if (round === 3) {
          return '<tool_call>{"tool":"run_command","params":{"command":"node app.js"}}</tool_call>';
        }
        if (round === 4) {
          return '<tool_call>{"tool":"run_command","params":{"command":"node app.js"}}</tool_call>';
        }
        return "Edited app.js and ran node app.js twice (output: new).";
      },
    });

    assert.equal(result.toolCalls.length, 3);
    assert.equal(result.toolCalls[0].tool, "edit_file");
    assert.equal(result.toolCalls[0].status, "done");
    assert.equal(result.toolCalls[1].tool, "run_command");
    assert.equal(result.toolCalls[1].status, "done");
    assert.equal(result.toolCalls[1].result.result.stdout, "new");
    assert.equal(result.toolCalls[2].tool, "run_command");
    assert.equal(result.toolCalls[2].status, "done");
    // Second run_command did NOT prompt again because first click returned alwaysAllow: true
    assert.equal(approvalPrompts, 1);
    assert.equal(fs.readFileSync(path.join(dir, "app.js"), "utf8"), "const msg = 'new';\nconsole.log(msg);\n");
    assert.match(result.reply, /output: new/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Skydive supports KDE Wayland portal, window minimization (e.g. Codeium), screen drawings & anywhere text, and Gizmo Server vision images", async () => {
  const { isGnomeWayland } = require("../electron/skydive/opensky/gnome");
  assert.equal(
    isGnomeWayland({ WAYLAND_DISPLAY: "wayland-0", XDG_CURRENT_DESKTOP: "KDE" }),
    true,
  );
  assert.equal(
    isGnomeWayland({ WAYLAND_DISPLAY: "wayland-0", XDG_CURRENT_DESKTOP: "GNOME" }),
    true,
  );

  // 1. Parse multi-drawing + text callout step
  const drawStep = parseSkydiveAction(
    JSON.stringify({
      thought: "Highlighting the minimize button and adding an on-screen label.",
      caption: "Pointing to minimize",
      action: "finish",
      text: "Drawn arrow and floating note on screen.",
      drawings: [
        { type: "arrow", x: 600, y: 200, to_x: 920, to_y: 40, color: "cyan", label: "Minimize" },
        { type: "circle", x: 920, y: 40, radius: 24, color: "amber" },
        { type: "text", x: 500, y: 180, text: "Click here to minimize!", color: "cyan", size: "lg" },
        { type: "path", points: [[100, 100], [160, 140], [220, 120]], color: "emerald" },
      ],
    }),
  );
  assert.equal(drawStep.action, "finish");
  assert.equal(drawStep.drawings.length, 4);
  assert.equal(drawStep.drawings[2].type, "text");
  assert.equal(drawStep.drawings[2].text, "Click here to minimize!");

  // 2. SkydiveEngine executes minimize_window ("Can you minimize Codeium?") + keeps drawings visible when HUD is open
  const overlayCmds = [];
  const events = [];
  const minimizedWindows = [];
  let stepCall = 0;

  const engine = new SkydiveEngine({
    driver: {
      getCapabilities: () => ({ platform: "linux", sessionType: "Wayland (KDE)", driverReady: true }),
      captureScreen: async () => ({
        dataUrl: "data:image/png;base64,iVBORw0KGgo=",
        width: 1920,
        height: 1080,
      }),
      minimizeWindow: async (win) => {
        minimizedWindows.push(win);
        return { ok: true, window: win };
      },
    },
    sendOverlay: (cmd) => overlayCmds.push(cmd),
    emitEvent: (ev) => events.push(ev),
    isHudOpen: () => true,
    chatCompletionFn: async ({ messages }) => {
      stepCall++;
      assert.equal(messages[1].imageDataUrl, "data:image/png;base64,iVBORw0KGgo=");
      if (stepCall === 1) {
        return JSON.stringify({
          thought: "Codeium window is open, minimizing it now.",
          caption: "Minimizing Codeium",
          action: "minimize_window",
          window: "Codeium",
          drawings: [
            { type: "text", x: 480, y: 120, text: "Minimizing Codeium...", color: "cyan", size: "md" },
          ],
        });
      }
      return JSON.stringify({
        thought: "Codeium is minimized.",
        caption: "Done",
        action: "finish",
        text: "Minimized Codeium for you.",
      });
    },
  });

  await engine.run({
    goal: "Can you minimize Codeium?",
    settings: { activeProvider: "gizmo", activeModel: "freellmapi:auto:best", skydive: { autoMinimize: false } },
    executionMode: "act",
  });

  assert.deepEqual(minimizedWindows, ["Codeium"]);
  assert.ok(overlayCmds.some((c) => c.type === "draw" && c.items[0].type === "text"));
  assert.ok(!overlayCmds.some((c) => c.type === "clear_drawings"), "Persistent drawings should stay until cleared");
  assert.ok(events.some((e) => e.type === "completed" && /Minimized Codeium/.test(e.summary)));

  // 3. Verify provider-client forwards imageDataUrl as normalized images[] to /api/raw/chat
  let capturedBody = null;
  const mockServer = await startMockServer((record, res) => {
    if (record.url === "/api/raw/chat") {
      capturedBody = record.body;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ content: "I see your desktop." }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  try {
    const out = await providerClient.chatCompletion({
      settings: {
        gizmoServerUrl: mockServer.url,
        gizmoToken: "tok",
        gizmoRole: "admin",
        activeProvider: "gizmo",
        activeModel: "freellmapi:auto:best",
      },
      provider: "gizmo",
      model: "freellmapi:auto:best",
      messages: [
        { role: "system", content: "Vision test" },
        { role: "user", content: "What is on screen?", imageDataUrl: "data:image/jpeg;base64,AAAA" },
      ],
    });
    assert.equal(out, "I see your desktop.");
    assert.ok(Array.isArray(capturedBody.images) && capturedBody.images.length === 1);
    assert.equal(capturedBody.images[0].mime, "image/jpeg");
    assert.equal(capturedBody.images[0].b64, "AAAA");
  } finally {
    await mockServer.close();
  }
});
