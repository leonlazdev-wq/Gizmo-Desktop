const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {
  SECRET_KEYS,
  setSecret,
  getAllSecretsDecrypted,
  getSecretsStatus,
} = require("./secrets-store");

const DATA_DIR = path.join(os.homedir(), ".gizmo-desktop");
const SETTINGS_PATH = path.join(DATA_DIR, "settings.json");
const SESSIONS_PATH = path.join(DATA_DIR, "sessions.json");

const DEFAULT_SETTINGS = {
  // Connections
  gizmoServerUrl: "https://gizmo-ai.com",
  gizmoUsername: "",
  gizmoRole: "", // "admin" | "user" | ""
  ollamaUrl: "http://127.0.0.1:11434",
  llamaServerUrl: "http://127.0.0.1:8080",
  lmStudioUrl: "http://127.0.0.1:1234",
  customOpenAiUrl: "",

  // User-supplied Model IDs per API-key provider.
  // Every API provider EXCEPT NVIDIA NIM Free Tier requires explicit user Model IDs.
  providerModels: {
    nvidia: [],
    openai: [],
    anthropic: [],
    gemini: [],
    openrouter: [],
    custom: [],
  },

  // Active selection (strict routing target for Code, Work, Agent & Skydive)
  activeProvider: "gizmo", // gizmo | ollama | llama | lmstudio | nvidia | openai | anthropic | gemini | openrouter | custom
  activeModel: "auto",
  effort: "medium", // low | medium | high | max
  mode: "code", // code | work | agent | skydive | hub
  workspacePath: "",

  // Codex-style code execution approval mode
  code: {
    approvalMode: "auto_edit", // suggest | auto_edit | full_auto
    contextBudgetChars: 72000,
  },

  // Skydive ("Hey Gizmo")
  skydive: {
    wakeWord: "hey gizmo",
    continuousListening: false,
    executionMode: "act", // Unified action, guidance, and drawing mode
    approvalPolicy: "destructive", // destructive | every_click | auto
    typingSpeed: "fast", // fast | human
    autoMinimize: true,
    showOverlay: true,
    hotkey: "CommandOrControl+Shift+G",
    sttBackend: "local-whisper", // multilingual, local Vulkan-backed Whisper runtime
    whisperUrl: "http://127.0.0.1:8178/inference",
    maxSteps: 20,
    visionModel: "", // optional override; uses exact activeProvider + activeModel if blank
  },

  // Agent Mode (browser)
  agent: {
    speedMode: "fast", // fast | human
    maxSteps: 25,
    autoApproveSafeCodeTools: true,
  },

  // Appearance & Motion
  appearance: {
    theme: "gizmo", // gizmo | obsidian | light
    accent: "cyan", // cyan | emerald | amber | rose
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

function normalizeGizmoRole(role) {
  const r = String(role || "").trim().toLowerCase();
  if (r === "admin") return "admin";
  if (r) return "user";
  return "";
}

function stripSecrets(obj) {
  const clean = { ...obj };
  for (const key of SECRET_KEYS) delete clean[key];
  delete clean.secrets;
  if (Object.hasOwn(clean, "gizmoRole")) {
    clean.gizmoRole = normalizeGizmoRole(clean.gizmoRole);
  }
  return clean;
}

function loadRawSettings(baseDir = DATA_DIR) {
  const filePath = path.join(baseDir, "settings.json");
  let parsed = {};
  let migrated = false;
  try {
    if (fs.existsSync(filePath)) {
      parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) || {};
      // Migrate any legacy plaintext keys out of settings.json into the encrypted vault
      for (const key of SECRET_KEYS) {
        if (typeof parsed[key] === "string" && parsed[key].trim()) {
          setSecret(key, parsed[key].trim(), baseDir);
          delete parsed[key];
          migrated = true;
        }
      }
      if (migrated) {
        fs.writeFileSync(filePath, JSON.stringify(parsed, null, 2), {
          encoding: "utf8",
          mode: 0o600,
        });
      }
    }
  } catch {
    parsed = {};
  }
  const merged = deepMerge(DEFAULT_SETTINGS, stripSecrets(parsed));
  if (merged.skydive.executionMode !== "act") {
    merged.skydive.executionMode = "act";
    try {
      fs.writeFileSync(filePath, JSON.stringify(merged, null, 2), {
        encoding: "utf8",
        mode: 0o600,
      });
    } catch {
      // The in-memory settings remain unified when a legacy profile is read-only.
    }
  }
  return merged;
}

/** Internal main-process settings INCLUDING decrypted API keys from the encrypted vault. */
function loadSettings(baseDir = DATA_DIR) {
  const base = loadRawSettings(baseDir);
  const secrets = getAllSecretsDecrypted(baseDir);
  return { ...base, ...secrets, secrets: getSecretsStatus(baseDir) };
}

/** Renderer-safe settings with encrypted key status/masks ONLY (no plaintext keys). */
function loadPublicSettings(baseDir = DATA_DIR) {
  const base = loadRawSettings(baseDir);
  return { ...base, secrets: getSecretsStatus(baseDir) };
}

function saveSettings(patch, baseDir = DATA_DIR) {
  ensureDir(baseDir);
  const input = patch && typeof patch === "object" ? { ...patch } : {};

  // Route any supplied secret keys exclusively into the encrypted vault
  for (const key of SECRET_KEYS) {
    if (Object.hasOwn(input, key)) {
      const val = input[key];
      if (val === null || val === "__CLEAR__") {
        setSecret(key, "", baseDir);
      } else if (typeof val === "string" && val.trim()) {
        setSecret(key, val.trim(), baseDir);
      }
      delete input[key];
    }
  }

  // Sanitize providerModels arrays
  if (input.providerModels && typeof input.providerModels === "object") {
    const cleanedModels = {};
    for (const [prov, list] of Object.entries(input.providerModels)) {
      if (Array.isArray(list)) {
        cleanedModels[prov] = [...new Set(list.map((s) => String(s || "").trim()).filter(Boolean))];
      }
    }
    input.providerModels = cleanedModels;
  }

  const filePath = path.join(baseDir, "settings.json");
  const merged = deepMerge(loadRawSettings(baseDir), stripSecrets(input));
  merged.skydive.executionMode = "act";
  fs.writeFileSync(filePath, JSON.stringify(merged, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
  return loadSettings(baseDir);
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
  normalizeGizmoRole,
  loadSettings,
  loadPublicSettings,
  saveSettings,
  loadSessions,
  saveSessions,
};
