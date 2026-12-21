import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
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
    close: () => new Promise((resolve) => server.close(resolve)),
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
