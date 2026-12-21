const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const DATA_DIR = path.join(os.homedir(), ".gizmo-desktop");
const SETTINGS_PATH = path.join(DATA_DIR, "settings.json");
const SESSIONS_PATH = path.join(DATA_DIR, "sessions.json");

const DEFAULT_SETTINGS = {
  // Connections
  gizmoServerUrl: "http://127.0.0.1:7861",
  gizmoToken: "",
  gizmoUsername: "",
  ollamaUrl: "http://127.0.0.1:11434",
  llamaServerUrl: "http://127.0.0.1:8080",
  lmStudioUrl: "http://127.0.0.1:1234",
  customOpenAiUrl: "",
  customOpenAiKey: "",
  openaiApiKey: "",
  anthropicApiKey: "",
  geminiApiKey: "",
  openrouterApiKey: "",

  // Active selection
  activeProvider: "gizmo", // gizmo | ollama | llama | lmstudio | openai | anthropic | gemini | openrouter | custom
  activeModel: "auto",
  effort: "medium", // low | medium | high | max
  mode: "code", // code | work | agent | skydive
  workspacePath: "",

  // Skydive ("Hey Gizmo")
  skydive: {
    wakeWord: "hey gizmo",
    continuousListening: false,
    executionMode: "act", // act | guide | dry_run
    approvalPolicy: "destructive", // destructive | every_click | auto
    showOverlay: true,
    hotkey: "CommandOrControl+Shift+G",
    sttBackend: "webspeech", // webspeech | gizmo | whisper
    whisperUrl: "http://127.0.0.1:8178/inference",
    maxSteps: 15,
    visionModel: "", // optional override; uses activeModel if empty
  },

  // Agent Mode (browser)
  agent: {
    speedMode: "fast", // fast | human
    maxSteps: 25,
    autoApproveSafeCodeTools: true,
  },

  // Appearance & Motion
  appearance: {
    theme: "obsidian", // obsidian | graphite | paper
    accent: "emerald", // emerald | cyan | amber | rose
    motion: "full", // full | reduced
    fontSize: 14,
  },
};

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function deepMerge(base, patch) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      base[k] &&
      typeof base[k] === "object" &&
      !Array.isArray(base[k])
    ) {
      out[k] = deepMerge(base[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function loadSettings(baseDir = DATA_DIR) {
  const filePath = path.join(baseDir, "settings.json");
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      return deepMerge(DEFAULT_SETTINGS, parsed);
    }
  } catch {
    // Fall back to defaults on corrupt file
  }
  return deepMerge(DEFAULT_SETTINGS, {});
}

function saveSettings(patch, baseDir = DATA_DIR) {
  ensureDir(baseDir);
  const filePath = path.join(baseDir, "settings.json");
  const merged = deepMerge(loadSettings(baseDir), patch);
  fs.writeFileSync(filePath, JSON.stringify(merged, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
  return merged;
}

function loadSessions(baseDir = DATA_DIR) {
  const filePath = path.join(baseDir, "sessions.json");
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore
  }
  return [];
}

function saveSessions(sessions, baseDir = DATA_DIR) {
  ensureDir(baseDir);
  const filePath = path.join(baseDir, "sessions.json");
  const trimmed = Array.isArray(sessions) ? sessions.slice(0, 60) : [];
  fs.writeFileSync(filePath, JSON.stringify(trimmed, null, 2), "utf8");
  return trimmed;
}

module.exports = {
  DATA_DIR,
  SETTINGS_PATH,
  SESSIONS_PATH,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  loadSessions,
  saveSessions,
};
