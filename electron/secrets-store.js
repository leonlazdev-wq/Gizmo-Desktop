/**
 * Encrypted API key & token vault for Gizmo Desktop.
 *
 * Uses Electron's OS-backed safeStorage (GNOME Keyring / KWallet on Linux,
 * DPAPI on Windows, Keychain on macOS) when available, and always wraps /
 * falls back to AES-256-GCM authenticated encryption stored at mode 0600 in
 * ~/.gizmo-desktop/secrets.enc. Plaintext API keys are NEVER written to settings.json.
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const os = require("node:os");

const DEFAULT_DIR = path.join(os.homedir(), ".gizmo-desktop");

const SECRET_KEYS = [
  "gizmoToken",
  "nvidiaApiKey",
  "openaiApiKey",
  "anthropicApiKey",
  "geminiApiKey",
  "openrouterApiKey",
  "customOpenAiKey",
];

function getSafeStorage() {
  try {
    const electron = require("electron");
    if (electron?.safeStorage && electron.safeStorage.isEncryptionAvailable()) {
      return electron.safeStorage;
    }
  } catch {
    // Running in plain Node test environment — use AES-256-GCM vault
  }
  return null;
}

function getOrCreateMasterKey(baseDir = DEFAULT_DIR) {
  fs.mkdirSync(baseDir, { recursive: true });
  const keyFile = path.join(baseDir, ".vault.key");
  if (fs.existsSync(keyFile)) {
    const raw = fs.readFileSync(keyFile, "utf8").trim();
    const buf = Buffer.from(raw, "hex");
    if (buf.length === 32) return buf;
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(keyFile, key.toString("hex"), { encoding: "utf8", mode: 0o600 });
  try {
    fs.chmodSync(keyFile, 0o600);
  } catch {
    // Ignore on Windows
  }
  return key;
}

function encryptAesGcm(plaintext, baseDir = DEFAULT_DIR) {
  const key = getOrCreateMasterKey(baseDir);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(String(plaintext), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `aes256gcm:${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;
}

function decryptAesGcm(token, baseDir = DEFAULT_DIR) {
  const parts = String(token || "").split(":");
  if (parts.length !== 4 || parts[0] !== "aes256gcm") return "";
  const key = getOrCreateMasterKey(baseDir);
  const iv = Buffer.from(parts[1], "base64");
  const tag = Buffer.from(parts[2], "base64");
  const data = Buffer.from(parts[3], "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

function encryptSecret(plaintext, baseDir = DEFAULT_DIR) {
  const value = String(plaintext || "").trim();
  if (!value) return "";
  const ss = getSafeStorage();
  if (ss) {
    try {
      return `os:${ss.encryptString(value).toString("base64")}`;
    } catch {
      // Fall back to AES-256-GCM
    }
  }
  return encryptAesGcm(value, baseDir);
}

function decryptSecret(stored, baseDir = DEFAULT_DIR) {
  const raw = String(stored || "").trim();
  if (!raw) return "";
  if (raw.startsWith("os:")) {
    const ss = getSafeStorage();
    if (!ss) return "";
    try {
      return ss.decryptString(Buffer.from(raw.slice(3), "base64"));
    } catch {
      return "";
    }
  }
  if (raw.startsWith("aes256gcm:")) {
    try {
      return decryptAesGcm(raw, baseDir);
    } catch {
      return "";
    }
  }
  return "";
}

function loadVaultRaw(baseDir = DEFAULT_DIR) {
  const file = path.join(baseDir, "secrets.enc");
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      if (parsed && typeof parsed === "object") return parsed;
    }
  } catch {
    // Ignore corrupt file
  }
  return {};
}

function saveVaultRaw(vault, baseDir = DEFAULT_DIR) {
  fs.mkdirSync(baseDir, { recursive: true });
  const file = path.join(baseDir, "secrets.enc");
  fs.writeFileSync(file, JSON.stringify(vault, null, 2), { encoding: "utf8", mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // Ignore on Windows
  }
}

function getSecret(name, baseDir = DEFAULT_DIR) {
  const vault = loadVaultRaw(baseDir);
  return decryptSecret(vault[name], baseDir);
}

function setSecret(name, plaintext, baseDir = DEFAULT_DIR) {
  const vault = loadVaultRaw(baseDir);
  const clean = String(plaintext || "").trim();
  if (!clean) {
    delete vault[name];
  } else {
    vault[name] = encryptSecret(clean, baseDir);
  }
  saveVaultRaw(vault, baseDir);
  return Boolean(clean);
}

function deleteSecret(name, baseDir = DEFAULT_DIR) {
  const vault = loadVaultRaw(baseDir);
  delete vault[name];
  saveVaultRaw(vault, baseDir);
}

function maskSecret(plaintext) {
  const s = String(plaintext || "").trim();
  if (!s) return "";
  if (s.length <= 8) return "••••••••";
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function getAllSecretsDecrypted(baseDir = DEFAULT_DIR) {
  const vault = loadVaultRaw(baseDir);
  const out = {};
  for (const key of SECRET_KEYS) {
    out[key] = decryptSecret(vault[key], baseDir);
  }
  return out;
}

function getSecretsStatus(baseDir = DEFAULT_DIR) {
  const vault = loadVaultRaw(baseDir);
  const status = {};
  for (const key of SECRET_KEYS) {
    const val = decryptSecret(vault[key], baseDir);
    status[key] = {
      configured: Boolean(val),
      masked: maskSecret(val),
      encrypted: Boolean(vault[key]),
      backend: vault[key]?.startsWith("os:") ? "os-keyring" : vault[key] ? "aes-256-gcm" : "none",
    };
  }
  return status;
}

module.exports = {
  SECRET_KEYS,
  encryptSecret,
  decryptSecret,
  getSecret,
  setSecret,
  deleteSecret,
  maskSecret,
  getAllSecretsDecrypted,
  getSecretsStatus,
};
